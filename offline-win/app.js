marked.setOptions({ breaks: true, gfm: true });

const tauriInvoke = window.__TAURI__?.core?.invoke || null;

// Сетевое состояние и блокировки
let clientInfo = { client_id: 'local', user_label: 'Локально', data_dir: '' };
let notes = [];
let noteLinks = [];
let graphs = [];
let locks = new Map(); // noteId -> { note_id, user, client_id, updated_at }

let activeNoteId = null;
let activeNoteReadOnly = false;
let activeNoteLockOwner = '';
let activeNoteFreed = false;
let lastReadOnlyStamp = '';
let hasUnsavedChanges = false;
let selectSeq = 0;
let isSyncing = false;

let selectedTags = new Set();
let activeGraphId = 'all';
let searchQuery = '';
let isGraphMode = false;
let isGraphLinkMode = false;
let graphLinkSourceId = null;
let collapsedIds = new Set();
let saveTimer = null;
let networkInstance = null;
let lastGraphSignature = '';

// Состояние единого WYSIWYG-редактора и холста
const STANDARD_WIDTH = 1500;
const CUSTOM_WIDTH_STORAGE_KEY = 'kb_win_custom_page_width';
let savedCustomWidth = loadSavedCustomWidth();
let currentPageWidth = STANDARD_WIDTH;
let saveWidthFeedbackTimer = null;

let canvasObjects = [];
let canvasArrows = [];
let selectedObjId = null;
let selectedArrowId = null;
let isArrowConnectMode = false;
let arrowConnectStart = null; // { objId, anchor }
let isInteracting = false;
let savedRange = null;
let lastEditableEl = null;
let wikiReplaceBrackets = false;
let lightboxCurrentPath = null;

const ANCHORS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const imageUrlCache = new Map();

// Элементы DOM
const appEl = document.getElementById('app');
const searchInput = document.getElementById('searchInput');
const tagsDropdownEl = document.getElementById('tagsDropdown');
const tagsDropdownBtn = document.getElementById('tagsDropdownBtn');
const tagsDropdownLabel = document.getElementById('tagsDropdownLabel');
const tagsDropdownMenu = document.getElementById('tagsDropdownMenu');
const notesListEl = document.getElementById('notesList');
const storageInfoEl = document.getElementById('storageInfo');
const openDataDirBtn = document.getElementById('openDataDirBtn');

const emptyStateEl = document.getElementById('emptyState');
const editorFieldsEl = document.getElementById('editorFields');
const graphViewEl = document.getElementById('graphView');
const graphCanvasEl = document.getElementById('graphCanvas');
const graphToggleBtn = document.getElementById('graphToggleBtn');

const graphSelect = document.getElementById('graphSelect');
const newGraphBtn = document.getElementById('newGraphBtn');
const deleteGraphBtn = document.getElementById('deleteGraphBtn');
const graphLinkTypeSelect = document.getElementById('graphLinkTypeSelect');
const graphLinkModeBtn = document.getElementById('graphLinkModeBtn');
const graphHintEl = document.getElementById('graphHint');
const graphCreatorEl = document.getElementById('graphCreator');
const graphNameInput = document.getElementById('graphNameInput');
const graphFilterType = document.getElementById('graphFilterType');
const graphFilterValue = document.getElementById('graphFilterValue');
const graphCustomNotesEl = document.getElementById('graphCustomNotes');

const lockBannerEl = document.getElementById('lockBanner');
const lockBannerTextEl = document.getElementById('lockBannerText');
const lockActionBtn = document.getElementById('lockActionBtn');

const breadcrumbsEl = document.getElementById('breadcrumbs');
const pageWidthPresetEl = document.getElementById('pageWidthPreset');
const pageWidthInputEl = document.getElementById('pageWidthInput');
const saveCustomWidthBtn = document.getElementById('saveCustomWidthBtn');
const parentSelect = document.getElementById('parentSelect');
const titleInput = document.getElementById('noteTitle');
const tagsInput = document.getElementById('noteTags');
const noteGraphsBarEl = document.getElementById('noteGraphsBar');
const formatBarEl = document.getElementById('formatBar');
const addTextBlockBtn = document.getElementById('addTextBlockBtn');
const arrowModeBtn = document.getElementById('arrowModeBtn');
const attDropdownBtn = document.getElementById('attDropdownBtn');
const attDropdownCountEl = document.getElementById('attDropdownCount');
const attDropdownMenuEl = document.getElementById('attDropdownMenu');
const mobileAttBtn = document.getElementById('mobileAttBtn');
const mobileAttCountEl = document.getElementById('mobileAttCount');
const mobileSettingsBtn = document.getElementById('mobileSettingsBtn');
const mobileSettingsDrawerEl = document.getElementById('mobileSettingsDrawer');
const mobileSettingsCloseBtn = document.getElementById('mobileSettingsCloseBtn');
const mobileAddChildBtn = document.getElementById('mobileAddChildBtn');
const mobilePinBtn = document.getElementById('mobilePinBtn');
const mobileDeleteBtn = document.getElementById('mobileDeleteBtn');

const canvasHintEl = document.getElementById('canvasHint');
const arrowToolbarEl = document.getElementById('arrowToolbar');
const arrowLabelInput = document.getElementById('arrowLabelInput');
const arrowColorsEl = document.getElementById('arrowColors');

const noteSheetScrollEl = document.getElementById('noteSheetScroll');
const noteSheetEl = document.getElementById('noteSheet');
const noteEditorEl = document.getElementById('noteEditor');
const arrowsLayerEl = document.getElementById('arrowsLayer');
const arrowLabelsLayerEl = document.getElementById('arrowLabelsLayer');
const objectsLayerEl = document.getElementById('objectsLayer');

const fileInput = document.getElementById('fileInput');
const pinBtn = document.getElementById('pinBtn');
const deleteBtn = document.getElementById('deleteBtn');
const statusEl = document.getElementById('status');

const uploadProgressEl = document.getElementById('uploadProgress');
const uploadProgressNameEl = document.getElementById('uploadProgressName');
const uploadProgressPercentEl = document.getElementById('uploadProgressPercent');
const uploadProgressFillEl = document.getElementById('uploadProgressFill');

const linkTypeSelect = document.getElementById('linkTypeSelect');
const linkTargetSelect = document.getElementById('linkTargetSelect');
const addLinkBtn = document.getElementById('addLinkBtn');
const linksListEl = document.getElementById('linksList');

// Модалки
const lightboxModal = document.getElementById('lightboxModal');
const lightboxImg = document.getElementById('lightboxImg');
const lightboxTitle = document.getElementById('lightboxTitle');
const lightboxOpenExternal = document.getElementById('lightboxOpenExternal');

const wikiPickerModal = document.getElementById('wikiPickerModal');
const wikiPickerSearch = document.getElementById('wikiPickerSearch');
const wikiPickerList = document.getElementById('wikiPickerList');

// --- Утилиты ---
function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getDefaultPageWidth() {
  return STANDARD_WIDTH;
}

function clampPageWidth(val) {
  const num = Math.round(Number(val) || STANDARD_WIDTH);
  return Math.max(320, Math.min(3600, num));
}

function loadSavedCustomWidth() {
  try {
    const raw = localStorage.getItem(CUSTOM_WIDTH_STORAGE_KEY);
    if (!raw) return null;
    const num = Math.round(Number(raw));
    if (Number.isFinite(num) && num >= 320 && num <= 3600) return num;
  } catch {}
  return null;
}

function persistCustomWidth(px) {
  const clean = clampPageWidth(px);
  savedCustomWidth = clean;
  try {
    localStorage.setItem(CUSTOM_WIDTH_STORAGE_KEY, String(clean));
  } catch {}
  return clean;
}

function shortUserName(userLabel) {
  return String(userLabel || '').split(' (')[0].trim() || 'Коллега';
}

function isImageFile(name) {
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name || '');
}

function guessMime(name, fallback) {
  if (fallback) return fallback;
  const ext = (name || '').split('.').pop().toLowerCase();
  const map = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    svg: 'image/svg+xml'
  };
  return map[ext] || 'application/octet-stream';
}

function getFileExt(name) {
  const parts = (name || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase().slice(0, 5) : 'FILE';
}

function getFileIcon(name) {
  const ext = getFileExt(name);
  if (['pdf'].includes(ext)) return '📕';
  if (['doc', 'docx', 'rtf', 'txt'].includes(ext)) return '📘';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return '📗';
  if (['ppt', 'pptx'].includes(ext)) return '📙';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '🗜';
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return '🎵';
  if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) return '🎬';
  return '📄';
}

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sortNotes() {
  notes.sort((a, b) => {
    const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });
}

function normalizeState(rawState) {
  const normNotes = (rawState.notes || []).map(n => ({
    ...n,
    id: String(n.id),
    parent_id: n.parent_id !== null && n.parent_id !== undefined && n.parent_id !== '' ? String(n.parent_id) : null,
    title: n.title || '',
    content: n.content || '',
    tags: Array.isArray(n.tags) ? n.tags : [],
    attachments: Array.isArray(n.attachments) ? n.attachments : [],
    is_pinned: Boolean(n.is_pinned)
  }));

  const normLinks = (rawState.note_links || []).map(l => ({
    ...l,
    id: String(l.id),
    source_id: String(l.source_id),
    target_id: String(l.target_id),
    relation_type: l.relation_type || 'related'
  }));

  const normGraphs = (rawState.graphs || []).map(g => ({
    ...g,
    id: String(g.id),
    name: g.name || 'Граф',
    filter_type: g.filter_type || 'custom',
    filter_value: g.filter_value !== null && g.filter_value !== undefined ? String(g.filter_value) : '',
    note_ids: Array.isArray(g.note_ids) ? g.note_ids.map(String) : []
  }));

  const normLocks = new Map();
  (rawState.locks || []).forEach(lk => {
    normLocks.set(String(lk.note_id), { ...lk, note_id: String(lk.note_id) });
  });

  return { normNotes, normLinks, normGraphs, normLocks };
}

function getNotePathString(note) {
  const path = [];
  let curr = notes.find(n => n.id === note.parent_id);
  const visited = new Set([note.id]);
  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    path.unshift(curr.title.trim() || 'Без названия');
    curr = notes.find(n => n.id === curr.parent_id);
  }
  return path.length ? 'Корень / ' + path.join(' / ') : 'Корень';
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла'));
    reader.readAsDataURL(file);
  });
}

async function getAttachmentDataUrl(path, name = '', mime = '') {
  if (!path) return null;
  if (imageUrlCache.has(path)) return imageUrlCache.get(path);
  if (!tauriInvoke) return null;
  try {
    const base64 = await tauriInvoke('read_file_base64', { relPath: path });
    const url = `data:${guessMime(name || path, mime)};base64,${base64}`;
    imageUrlCache.set(path, url);
    return url;
  } catch (err) {
    console.error('Ошибка чтения изображения:', err);
    return null;
  }
}

// --- Шторка свойств при узком окне и выпадающее меню файлов ---
function openMobileSettings() {
  closeAttachmentsMenu();
  mobileSettingsDrawerEl.classList.add('open');
}

function closeMobileSettings() {
  mobileSettingsDrawerEl.classList.remove('open');
}

mobileSettingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (mobileSettingsDrawerEl.classList.contains('open')) closeMobileSettings();
  else openMobileSettings();
});

mobileSettingsCloseBtn.addEventListener('click', closeMobileSettings);
mobileSettingsDrawerEl.addEventListener('click', (e) => {
  if (e.target === mobileSettingsDrawerEl) closeMobileSettings();
});

function closeAttachmentsMenu() {
  attDropdownMenuEl.classList.remove('open');
}

function toggleAttachmentsMenu(triggerBtn) {
  if (attDropdownMenuEl.classList.contains('open')) {
    closeAttachmentsMenu();
    return;
  }
  closeMobileSettings();
  const rect = triggerBtn.getBoundingClientRect();
  attDropdownMenuEl.style.top = `${Math.min(window.innerHeight - 120, Math.round(rect.bottom + 6))}px`;
  if (window.innerWidth <= 760) {
    attDropdownMenuEl.style.left = '8px';
    attDropdownMenuEl.style.right = '8px';
    attDropdownMenuEl.style.width = 'auto';
  } else {
    attDropdownMenuEl.style.left = 'auto';
    attDropdownMenuEl.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`;
    attDropdownMenuEl.style.width = '310px';
  }
  attDropdownMenuEl.classList.add('open');
}

attDropdownBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleAttachmentsMenu(attDropdownBtn);
});

mobileAttBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleAttachmentsMenu(mobileAttBtn);
});

window.addEventListener('resize', () => {
  closeAttachmentsMenu();
  if (window.innerWidth > 760) closeMobileSettings();
});

// --- Формат хранения заметки v2 + обратная совместимость со старым Markdown ---
function sanitizeRichHtml(html) {
  return DOMPurify.sanitize(html || '', {
    ADD_ATTR: ['data-wiki', 'data-wiki-id', 'contenteditable', 'checked', 'type', 'class']
  });
}

function parseNoteContent(raw) {
  const defWidth = getDefaultPageWidth();
  if (!raw) return { html: '', pageWidth: defWidth, objects: [], arrows: [] };
  if (typeof raw === 'string' && raw.startsWith('{"__kb_v":2')) {
    try {
      const parsed = JSON.parse(raw);
      return {
        html: parsed.html || '',
        pageWidth: clampPageWidth(parsed.pageWidth || defWidth),
        objects: Array.isArray(parsed.objects) ? parsed.objects : [],
        arrows: Array.isArray(parsed.arrows) ? parsed.arrows : []
      };
    } catch {}
  }

  // Автоконвертация старого Markdown (без записи на диск в режиме чтения)
  const legacyObjects = [];
  let imgY = 40;
  let md = String(raw).replace(/!\[([^\]]*)\]\(attachment:([^)]+)\)/g, (_, alt, path) => {
    legacyObjects.push({
      id: uid('obj'),
      type: 'image',
      x: 24,
      y: imgY,
      w: 240,
      h: 170,
      path: path.trim(),
      name: alt || 'Изображение',
      ratioApplied: false
    });
    imgY += 190;
    return '';
  });

  md = md.replace(/\[\[([^\]]+)\]\]/g, (_, inner) => {
    const token = parseWikiToken(inner);
    const target = resolveWikiTarget(token);
    const display = escapeHtml(target ? (target.title.trim() || token.label) : token.label);
    const idAttr = target ? `data-wiki-id="${escapeHtml(target.id)}"` : (token.id ? `data-wiki-id="${escapeHtml(token.id)}"` : '');
    const cls = target ? 'wiki-link' : 'wiki-link missing';
    return `<span class="${cls}" contenteditable="false" ${idAttr} data-wiki="${escapeHtml(token.label)}">${display}</span>`;
  });

  let html = marked.parse(md);
  const tmp = document.createElement('div');
  tmp.innerHTML = sanitizeRichHtml(html);
  tmp.querySelectorAll('li').forEach(li => {
    const cb = li.querySelector(':scope > input[type="checkbox"]');
    if (cb) {
      const row = document.createElement('div');
      row.className = 'kb-check-row' + (cb.checked ? ' checked' : '');
      const newCb = document.createElement('input');
      newCb.type = 'checkbox';
      if (cb.checked) newCb.setAttribute('checked', '');
      const span = document.createElement('span');
      span.className = 'kb-check-text';
      cb.remove();
      span.innerHTML = li.innerHTML.trim() || '<br>';
      row.appendChild(newCb);
      row.appendChild(span);
      li.replaceWith(row);
    }
  });
  return { html: tmp.innerHTML, pageWidth: defWidth, objects: legacyObjects, arrows: [] };
}

function getSerializedEditorHtml(el) {
  el.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    if (cb.checked) cb.setAttribute('checked', '');
    else cb.removeAttribute('checked');
  });
  return sanitizeRichHtml(el.innerHTML);
}

function serializeCurrentNoteContent() {
  return JSON.stringify({
    __kb_v: 2,
    pageWidth: currentPageWidth,
    html: getSerializedEditorHtml(noteEditorEl),
    objects: canvasObjects,
    arrows: canvasArrows
  });
}

function getNoteSearchableText(note) {
  const raw = note.content || '';
  if (!raw.startsWith('{"__kb_v":2')) return raw;
  try {
    const parsed = JSON.parse(raw);
    const tmp = document.createElement('div');
    tmp.innerHTML = parsed.html || '';
    const mainText = tmp.textContent || '';
    const blockTexts = (parsed.objects || [])
      .filter(o => o.type === 'text')
      .map(o => {
        tmp.innerHTML = o.html || '';
        return tmp.textContent || '';
      })
      .join(' ');
    const arrowTexts = (parsed.arrows || []).map(a => a.label || '').join(' ');
    return `${mainText} ${blockTexts} ${arrowTexts}`;
  } catch {
    return raw;
  }
}

function extractWikiTargetsFromNote(note) {
  const raw = note.content || '';
  const targets = new Map();
  const addTarget = (t) => { if (t && t.id !== note.id) targets.set(t.id, t); };

  if (!raw.startsWith('{"__kb_v":2')) {
    const matches = [...raw.matchAll(/\[\[([^\]]+)\]\]/g)];
    matches.forEach(m => addTarget(resolveWikiTarget(parseWikiToken(m[1]))));
    return [...targets.values()];
  }

  try {
    const parsed = JSON.parse(raw);
    const htmlChunks = [parsed.html || ''];
    (parsed.objects || []).forEach(o => { if (o.type === 'text' && o.html) htmlChunks.push(o.html); });
    const tmp = document.createElement('div');
    htmlChunks.forEach(chunk => {
      tmp.innerHTML = chunk;
      tmp.querySelectorAll('.wiki-link').forEach(el => {
        const id = el.getAttribute('data-wiki-id');
        const label = el.getAttribute('data-wiki') || el.textContent || '';
        addTarget(resolveWikiTarget({ id: id || null, label }));
      });
    });
  } catch {}
  return [...targets.values()];
}

// --- Сетевые блокировки и фоновая синхронизация ---
async function releaseCurrentLock() {
  if (!activeNoteId || activeNoteReadOnly || !tauriInvoke) return;
  const idToRelease = activeNoteId;
  try {
    await tauriInvoke('release_lock', { noteId: idToRelease });
    locks.delete(idToRelease);
  } catch (err) {
    console.error('Ошибка снятия блокировки:', err);
  }
}

function applyLockUI() {
  const ro = activeNoteReadOnly;
  editorFieldsEl.classList.toggle('read-only', ro);

  titleInput.readOnly = ro;
  tagsInput.readOnly = ro;
  parentSelect.disabled = ro;
  pageWidthPresetEl.disabled = ro;
  pageWidthInputEl.disabled = ro;
  saveCustomWidthBtn.disabled = ro;
  pinBtn.disabled = ro;
  mobilePinBtn.disabled = ro;
  deleteBtn.disabled = ro;
  mobileDeleteBtn.disabled = ro;
  linkTypeSelect.disabled = ro;
  linkTargetSelect.disabled = ro;
  addLinkBtn.disabled = ro;

  noteEditorEl.contentEditable = ro ? 'false' : 'true';
  noteEditorEl.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.disabled = ro; });
  objectsLayerEl.querySelectorAll('.obj-text-body').forEach(body => {
    body.contentEditable = ro ? 'false' : 'true';
    body.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.disabled = ro; });
  });

  if (ro) {
    if (isArrowConnectMode) setArrowConnectMode(false);
    if (selectedArrowId) {
      selectedArrowId = null;
      updateArrowToolbar();
      renderCanvasArrows();
    }
    lockBannerEl.style.display = 'flex';
    if (activeNoteFreed) {
      lockBannerEl.className = 'lock-banner freed';
      lockBannerTextEl.textContent = '🔓 Заметка освободилась — можно перейти к редактированию';
      lockActionBtn.textContent = '✏️ Редактировать';
      lockActionBtn.className = 'btn btn-sm';
    } else {
      lockBannerEl.className = 'lock-banner';
      lockBannerTextEl.textContent = `🔒 Редактирует: ${activeNoteLockOwner} — только чтение (изменения подгружаются автоматически)`;
      lockActionBtn.textContent = '🔄 Проверить';
      lockActionBtn.className = 'btn btn-secondary btn-sm';
    }
    statusEl.textContent = 'Только чтение';
  } else {
    lockBannerEl.style.display = 'none';
  }
}

lockActionBtn.onclick = async () => {
  if (!activeNoteId) return;
  await selectNote(activeNoteId, true);
};

async function initApp() {
  renderPageWidthOptions();
  if (tauriInvoke) {
    try {
      clientInfo = await tauriInvoke('get_client_info');
      storageInfoEl.textContent = `👤 ${shortUserName(clientInfo.user_label)}`;
      storageInfoEl.title = `${clientInfo.user_label}\nПапка базы: ${clientInfo.data_dir}`;
    } catch (err) {
      console.error(err);
    }
  }
  await syncFromDisk(true);

  // Фоновая синхронизация каждые 3.5 секунды
  setInterval(() => syncFromDisk(false), 3500);

  // Поддержание своей блокировки каждые 15 секунд
  setInterval(async () => {
    if (!tauriInvoke || !activeNoteId || activeNoteReadOnly || isGraphMode) return;
    try {
      const ok = await tauriInvoke('heartbeat_lock', { noteId: activeNoteId });
      if (!ok) {
        activeNoteReadOnly = true;
        activeNoteFreed = false;
        activeNoteLockOwner = locks.get(activeNoteId)?.user || 'другой пользователь';
        clearTimeout(saveTimer);
        saveTimer = null;
        hasUnsavedChanges = false;
        applyLockUI();
        statusEl.textContent = 'Блокировка потеряна — чтение';
        await syncFromDisk(true);
      }
    } catch (err) {
      console.error('Ошибка heartbeat:', err);
    }
  }, 15000);

  window.addEventListener('focus', () => syncFromDisk(false));
  window.addEventListener('beforeunload', () => {
    if (hasUnsavedChanges && activeNoteId && !activeNoteReadOnly) {
      saveActiveNoteNow();
    }
  });
}

function buildGraphSignature() {
  const nSig = notes.map(n => `${n.id}:${n.title}:${n.parent_id}:${n.is_pinned}:${(n.tags || []).join(',')}`).join('|');
  const lSig = noteLinks.map(l => `${l.id}:${l.source_id}:${l.target_id}:${l.relation_type}`).join('|');
  const gSig = graphs.map(g => `${g.id}:${g.name}:${g.filter_type}:${g.filter_value}:${(g.note_ids || []).join(',')}`).join('|');
  return `${activeGraphId}#${activeNoteId}#${graphLinkSourceId}#${nSig}#${lSig}#${gSig}`;
}

async function syncFromDisk(forceRender = false) {
  if (isSyncing || !tauriInvoke) return;
  isSyncing = true;
  try {
    const rawState = await tauriInvoke('load_all_state');
    const { normNotes, normLinks, normGraphs, normLocks } = normalizeState(rawState);

    if (activeNoteId && !activeNoteReadOnly && (hasUnsavedChanges || saveTimer)) {
      const diskIdx = normNotes.findIndex(n => n.id === activeNoteId);
      if (diskIdx >= 0) {
        normNotes[diskIdx] = {
          ...normNotes[diskIdx],
          title: titleInput.value,
          tags: parseTags(tagsInput.value),
          content: serializeCurrentNoteContent()
        };
      }
    }

    notes = normNotes;
    noteLinks = normLinks;
    graphs = normGraphs;
    locks = normLocks;
    sortNotes();

    renderGraphSelect();
    renderTagsFilter();
    renderSidebarTree();

    if (isGraphMode) {
      const sig = buildGraphSignature();
      if (forceRender || sig !== lastGraphSignature) {
        lastGraphSignature = sig;
        renderGraph();
      }
    }

    if (activeNoteId && !isGraphMode) {
      const current = notes.find(n => n.id === activeNoteId);
      if (!current) {
        activeNoteReadOnly = false;
        closeEditor();
      } else {
        const lk = locks.get(activeNoteId);

        if (!activeNoteReadOnly) {
          if (lk && lk.client_id !== clientInfo.client_id) {
            activeNoteReadOnly = true;
            activeNoteLockOwner = lk.user;
            activeNoteFreed = false;
            clearTimeout(saveTimer);
            saveTimer = null;
            hasUnsavedChanges = false;
            titleInput.value = current.title || '';
            tagsInput.value = (current.tags || []).join(', ');
            loadNoteIntoSheet(current, true);
            renderNoteMeta(current);
            applyLockUI();
          } else if (!isInteracting) {
            renderBreadcrumbs(current);
            renderParentSelect(current);
            renderLinksPanel(current);
            renderNoteGraphsBar(current);
          }
        } else {
          if (lk && lk.client_id !== clientInfo.client_id) {
            activeNoteLockOwner = lk.user;
            activeNoteFreed = false;
          } else {
            activeNoteFreed = true;
          }
          applyLockUI();

          const stamp = `${current.id}:${current.updated_at}:${(current.content || '').length}:${(current.attachments || []).length}:${noteLinks.length}`;
          if (forceRender || stamp !== lastReadOnlyStamp) {
            lastReadOnlyStamp = stamp;
            titleInput.value = current.title || '';
            tagsInput.value = (current.tags || []).join(', ');
            loadNoteIntoSheet(current, true);
            renderNoteMeta(current);
            applyLockUI();
          }
        }
      }
    }
  } catch (err) {
    console.error('Ошибка синхронизации:', err);
  } finally {
    isSyncing = false;
  }
}

async function saveNoteToDisk(noteObj) {
  if (!tauriInvoke) return true;
  try {
    await tauriInvoke('save_note', {
      noteId: noteObj.id,
      json: JSON.stringify(noteObj, null, 2)
    });
    return true;
  } catch (err) {
    console.error('Ошибка сохранения заметки:', err);
    statusEl.textContent = String(err).includes('заблокирована') ? 'Заметка занята другим пользователем' : 'Ошибка сохранения';
    return false;
  }
}

openDataDirBtn.onclick = async () => {
  if (!tauriInvoke) return;
  try {
    await tauriInvoke('open_data_folder');
  } catch (err) {
    alert('Не удалось открыть папку: ' + err);
  }
};

// --- Ширина листа: «Стандартная (1500)», «Пользовательская» (сохраняемая) и «Вручную» ---
function renderPageWidthOptions() {
  pageWidthPresetEl.innerHTML = '';

  const stdOpt = document.createElement('option');
  stdOpt.value = 'standard';
  stdOpt.textContent = `Стандартная (${STANDARD_WIDTH})`;
  pageWidthPresetEl.appendChild(stdOpt);

  if (savedCustomWidth !== null) {
    const customOpt = document.createElement('option');
    customOpt.value = 'saved_custom';
    customOpt.textContent = `Пользовательская (${savedCustomWidth})`;
    pageWidthPresetEl.appendChild(customOpt);
  }

  const manualOpt = document.createElement('option');
  manualOpt.value = 'manual';
  manualOpt.textContent = 'Вручную';
  pageWidthPresetEl.appendChild(manualOpt);
}

function applyPageWidth(width, shouldClampObjects = false, preferSavedCustom = false) {
  currentPageWidth = clampPageWidth(width);
  noteSheetEl.style.width = `${currentPageWidth}px`;
  pageWidthInputEl.value = currentPageWidth;

  renderPageWidthOptions();
  if (preferSavedCustom && savedCustomWidth !== null && currentPageWidth === savedCustomWidth) {
    pageWidthPresetEl.value = 'saved_custom';
  } else if (currentPageWidth === STANDARD_WIDTH) {
    pageWidthPresetEl.value = 'standard';
  } else if (savedCustomWidth !== null && currentPageWidth === savedCustomWidth) {
    pageWidthPresetEl.value = 'saved_custom';
  } else {
    pageWidthPresetEl.value = 'manual';
  }

  if (shouldClampObjects) {
    let changed = false;
    canvasObjects.forEach(o => {
      const maxW = Math.max(80, currentPageWidth - 16);
      if (o.w > maxW) {
        if (o.type === 'image' && o.ratio) {
          o.w = maxW;
          o.h = Math.max(60, Math.round(o.w / o.ratio));
        } else {
          o.w = maxW;
        }
        changed = true;
      }
      if (o.x + o.w > currentPageWidth - 4) {
        o.x = Math.max(4, currentPageWidth - o.w - 4);
        changed = true;
      }
    });
    if (changed) {
      renderCanvasObjects();
      renderCanvasArrows();
    }
  }
  updateSheetBounds();
}

pageWidthPresetEl.addEventListener('change', () => {
  if (activeNoteReadOnly) return;
  const val = pageWidthPresetEl.value;
  if (val === 'manual') {
    pageWidthInputEl.focus();
    pageWidthInputEl.select();
    return;
  }
  if (val === 'saved_custom' && savedCustomWidth !== null) {
    applyPageWidth(savedCustomWidth, true, true);
    scheduleSave();
    return;
  }
  applyPageWidth(STANDARD_WIDTH, true, false);
  scheduleSave();
});

pageWidthInputEl.addEventListener('change', () => {
  if (activeNoteReadOnly) return;
  applyPageWidth(pageWidthInputEl.value, true, false);
  scheduleSave();
});

pageWidthInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!activeNoteReadOnly) {
      applyPageWidth(pageWidthInputEl.value, true, false);
      scheduleSave();
    }
    pageWidthInputEl.blur();
  }
});

saveCustomWidthBtn.addEventListener('click', () => {
  if (activeNoteReadOnly) return;
  const savedPx = persistCustomWidth(pageWidthInputEl.value);
  applyPageWidth(savedPx, true, true);
  scheduleSave();

  saveCustomWidthBtn.textContent = '✓';
  saveCustomWidthBtn.classList.add('saved');
  clearTimeout(saveWidthFeedbackTimer);
  saveWidthFeedbackTimer = setTimeout(() => {
    saveCustomWidthBtn.textContent = '💾';
    saveCustomWidthBtn.classList.remove('saved');
  }, 1200);
});

// --- Выпадающий фильтр тегов ---
tagsDropdownBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  tagsDropdownEl.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!tagsDropdownEl.contains(e.target)) tagsDropdownEl.classList.remove('open');
  if (!attDropdownMenuEl.contains(e.target) && !attDropdownBtn.contains(e.target) && !mobileAttBtn.contains(e.target)) {
    closeAttachmentsMenu();
  }
});

function renderTagsFilter() {
  const allTags = [...new Set(notes.flatMap(n => n.tags || []))].sort();
  [...selectedTags].forEach(t => { if (!allTags.includes(t)) selectedTags.delete(t); });

  if (!allTags.length) {
    tagsDropdownEl.style.display = 'none';
    tagsDropdownEl.classList.remove('open', 'has-selection');
    return;
  }

  tagsDropdownEl.style.display = 'block';
  tagsDropdownEl.classList.toggle('has-selection', selectedTags.size > 0);

  if (selectedTags.size === 0) tagsDropdownLabel.textContent = 'Теги: Все';
  else if (selectedTags.size <= 2) tagsDropdownLabel.textContent = 'Теги: ' + [...selectedTags].map(t => '#' + t).join(', ');
  else tagsDropdownLabel.textContent = `Выбрано тегов: ${selectedTags.size}`;

  tagsDropdownMenu.innerHTML = '';

  if (selectedTags.size > 0) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tags-dropdown-clear';
    clearBtn.textContent = '× Сбросить выбор';
    clearBtn.onclick = () => { selectedTags.clear(); renderTagsFilter(); renderSidebarTree(); };
    tagsDropdownMenu.appendChild(clearBtn);
  }

  allTags.forEach(tag => {
    const label = document.createElement('label');
    label.className = 'tag-dropdown-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selectedTags.has(tag);
    cb.addEventListener('change', () => {
      if (cb.checked) selectedTags.add(tag);
      else selectedTags.delete(tag);
      renderTagsFilter();
      renderSidebarTree();
    });
    const text = document.createElement('span');
    text.textContent = '#' + tag;
    label.appendChild(cb);
    label.appendChild(text);
    tagsDropdownMenu.appendChild(label);
  });
}

// --- Дерево заметок ---
function renderSidebarTree() {
  notesListEl.innerHTML = '';
  const q = searchQuery.toLowerCase();

  if (q || selectedTags.size > 0) {
    const filtered = notes.filter(note => {
      const noteTags = note.tags || [];
      if (selectedTags.size > 0 && !noteTags.some(t => selectedTags.has(t))) return false;
      if (!q) return true;
      return (
        (note.title || '').toLowerCase().includes(q) ||
        getNoteSearchableText(note).toLowerCase().includes(q) ||
        noteTags.some(t => t.toLowerCase().includes(q))
      );
    });
    filtered.forEach(note => renderNoteRow(note, 0, false));
    return;
  }

  const notesMap = new Map(notes.map(n => [n.id, n]));
  const childrenMap = new Map();
  notes.forEach(n => {
    const pid = (n.parent_id && notesMap.has(n.parent_id)) ? n.parent_id : null;
    if (!childrenMap.has(pid)) childrenMap.set(pid, []);
    childrenMap.get(pid).push(n);
  });

  function renderBranch(parentId, depth) {
    const list = childrenMap.get(parentId) || [];
    list.forEach(note => {
      const kids = childrenMap.get(note.id) || [];
      renderNoteRow(note, depth, kids.length > 0);
      if (kids.length > 0 && !collapsedIds.has(note.id)) renderBranch(note.id, depth + 1);
    });
  }

  renderBranch(null, 0);
}

function renderNoteRow(note, depth, hasChildren) {
  const row = document.createElement('div');
  row.className = 'note-row' + (note.id === activeNoteId && !isGraphMode ? ' active' : '');
  row.style.paddingLeft = `${10 + depth * 16}px`;

  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'tree-toggle' + (hasChildren ? '' : ' empty');
  toggleBtn.textContent = collapsedIds.has(note.id) ? '▶' : '▼';
  toggleBtn.onclick = (e) => {
    e.stopPropagation();
    if (collapsedIds.has(note.id)) collapsedIds.delete(note.id);
    else collapsedIds.add(note.id);
    renderSidebarTree();
  };

  const main = document.createElement('div');
  main.className = 'note-row-main';

  const count = (note.attachments || []).length;
  const pinPrefix = note.is_pinned ? '📌 ' : '';
  const titleDiv = document.createElement('div');
  titleDiv.className = 'note-item-title';
  titleDiv.textContent = pinPrefix + (note.title.trim() || 'Без названия') + (count ? ` 📎${count}` : '');
  main.appendChild(titleDiv);

  const lk = locks.get(note.id);
  if (lk && lk.client_id !== clientInfo.client_id) {
    const lockBadge = document.createElement('div');
    lockBadge.className = 'note-lock-badge';
    lockBadge.textContent = `🔒 ${shortUserName(lk.user)}`;
    lockBadge.title = `Сейчас редактирует: ${lk.user}`;
    main.appendChild(lockBadge);
  }

  if ((note.tags || []).length) {
    const tagsDiv = document.createElement('div');
    tagsDiv.className = 'note-item-tags';
    note.tags.forEach(t => {
      const badge = document.createElement('span');
      badge.className = 'note-tag-badge';
      badge.textContent = '#' + t;
      tagsDiv.appendChild(badge);
    });
    main.appendChild(tagsDiv);
  }

  const addChildBtn = document.createElement('button');
  addChildBtn.className = 'tree-add-btn';
  addChildBtn.textContent = '+';
  addChildBtn.title = 'Создать подзаметку';
  addChildBtn.onclick = (e) => {
    e.stopPropagation();
    collapsedIds.delete(note.id);
    createNote(note.id);
  };

  row.appendChild(toggleBtn);
  row.appendChild(main);
  row.appendChild(addChildBtn);
  row.onclick = () => selectNote(note.id);
  notesListEl.appendChild(row);
}

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim();
  renderSidebarTree();
});

// --- Хлебные крошки и смена родительской ветки ---
function getDescendantIds(noteId) {
  const result = new Set([String(noteId)]);
  let added = true;
  while (added) {
    added = false;
    notes.forEach(n => {
      if (n.parent_id && result.has(n.parent_id) && !result.has(n.id)) {
        result.add(n.id);
        added = true;
      }
    });
  }
  return result;
}

function renderBreadcrumbs(note) {
  const path = [];
  let curr = note;
  const visited = new Set();
  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    path.unshift(curr);
    curr = notes.find(n => n.id === curr.parent_id);
  }

  breadcrumbsEl.innerHTML = '';
  const rootSpan = document.createElement('span');
  rootSpan.textContent = 'Корень';
  breadcrumbsEl.appendChild(rootSpan);

  path.forEach((n, idx) => {
    const sep = document.createElement('span');
    sep.textContent = ' / ';
    breadcrumbsEl.appendChild(sep);
    const item = document.createElement('span');
    item.textContent = n.title.trim() || 'Без названия';
    if (idx < path.length - 1) {
      item.className = 'crumb-link';
      item.onclick = () => selectNote(n.id);
    }
    breadcrumbsEl.appendChild(item);
  });
}

function renderParentSelect(note) {
  const forbidden = getDescendantIds(note.id);
  parentSelect.innerHTML = '<option value="">— Корень —</option>';
  notes.forEach(n => {
    if (forbidden.has(n.id)) return;
    const opt = document.createElement('option');
    opt.value = n.id;
    opt.textContent = n.title.trim() || 'Без названия';
    if (n.id === note.parent_id) opt.selected = true;
    parentSelect.appendChild(opt);
  });
}

parentSelect.addEventListener('change', async () => {
  if (activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  current.parent_id = parentSelect.value || null;
  current.updated_at = new Date().toISOString();
  statusEl.textContent = 'Сохранение...';
  const ok = await saveNoteToDisk(current);
  if (ok) {
    statusEl.textContent = 'Сохранено';
    sortNotes();
    renderSidebarTree();
    renderBreadcrumbs(current);
  }
});

// --- Создание, выбор и удаление заметок ---
function renderNoteMeta(note) {
  updatePinButton(note.is_pinned);
  renderBreadcrumbs(note);
  renderParentSelect(note);
  renderAttachmentsDropdown(note.attachments || []);
  renderLinksPanel(note);
  renderNoteGraphsBar(note);
}

function loadNoteIntoSheet(note, preserveScroll = false) {
  const prevTop = preserveScroll ? noteSheetScrollEl.scrollTop : 0;
  const prevLeft = preserveScroll ? noteSheetScrollEl.scrollLeft : 0;

  const data = parseNoteContent(note.content);
  noteEditorEl.innerHTML = sanitizeRichHtml(data.html);
  canvasObjects = data.objects;
  canvasArrows = data.arrows;
  if (!preserveScroll) {
    selectedObjId = null;
    selectedArrowId = null;
  } else {
    if (selectedObjId && !canvasObjects.some(o => o.id === selectedObjId)) selectedObjId = null;
    if (selectedArrowId && !canvasArrows.some(a => a.id === selectedArrowId)) selectedArrowId = null;
  }
  setArrowConnectMode(false);
  updateArrowToolbar();
  applyPageWidth(data.pageWidth, false);
  renderCanvasObjects();
  renderCanvasArrows();
  updateSheetBounds();

  if (preserveScroll) {
    noteSheetScrollEl.scrollTop = prevTop;
    noteSheetScrollEl.scrollLeft = prevLeft;
  } else {
    noteSheetScrollEl.scrollTop = 0;
    noteSheetScrollEl.scrollLeft = 0;
  }
}

async function createNote(parentId = null, initialTitle = '') {
  await flushPendingSave();
  await releaseCurrentLock();

  const now = new Date().toISOString();
  const emptyV2 = JSON.stringify({ __kb_v: 2, pageWidth: getDefaultPageWidth(), html: '', objects: [], arrows: [] });
  const newNote = {
    id: uid('n'),
    title: initialTitle,
    content: emptyV2,
    attachments: [],
    is_pinned: false,
    tags: selectedTags.size > 0 ? [...selectedTags] : [],
    parent_id: parentId ? String(parentId) : null,
    created_at: now,
    updated_at: now
  };

  if (tauriInvoke) {
    await tauriInvoke('acquire_lock', { noteId: newNote.id });
  }
  const ok = await saveNoteToDisk(newNote);
  if (!ok) return;

  notes.unshift(newNote);
  activeNoteId = newNote.id;
  activeNoteReadOnly = false;
  activeNoteLockOwner = '';
  activeNoteFreed = false;
  hasUnsavedChanges = false;

  closeMobileSettings();
  closeAttachmentsMenu();
  isGraphMode = false;
  graphToggleBtn.className = 'btn btn-secondary';
  graphViewEl.style.display = 'none';
  graphCreatorEl.style.display = 'none';
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';

  titleInput.value = newNote.title;
  tagsInput.value = newNote.tags.join(', ');
  loadNoteIntoSheet(newNote, false);
  renderNoteMeta(newNote);
  applyLockUI();
  renderTagsFilter();
  renderSidebarTree();
  statusEl.textContent = 'Сохранено';
  appEl.classList.add('mobile-edit');
  titleInput.focus();
}

function addChildNote() {
  if (!activeNoteId) return;
  closeMobileSettings();
  collapsedIds.delete(activeNoteId);
  createNote(activeNoteId);
}

document.getElementById('newNoteBtn').onclick = () => createNote(null);
document.getElementById('addChildBtn').onclick = addChildNote;
mobileAddChildBtn.onclick = addChildNote;

async function selectNote(id, forceReacquire = false) {
  const targetId = String(id);
  if (activeNoteId === targetId && !forceReacquire && !isGraphMode) {
    closeMobileSettings();
    closeAttachmentsMenu();
    appEl.classList.add('mobile-edit');
    return;
  }

  const mySeq = ++selectSeq;

  if (activeNoteId && (activeNoteId !== targetId || forceReacquire)) {
    await flushPendingSave();
    if (activeNoteId !== targetId) {
      await releaseCurrentLock();
    }
  }

  if (tauriInvoke) {
    try {
      const rawState = await tauriInvoke('load_all_state');
      if (mySeq !== selectSeq) return;
      const { normNotes, normLinks, normGraphs, normLocks } = normalizeState(rawState);
      notes = normNotes;
      noteLinks = normLinks;
      graphs = normGraphs;
      locks = normLocks;
      sortNotes();
    } catch (err) {
      console.error(err);
    }
  }

  const note = notes.find(n => n.id === targetId);
  if (!note) return;

  let acquired = true;
  let ownerUser = '';
  if (tauriInvoke) {
    try {
      const res = await tauriInvoke('acquire_lock', { noteId: targetId });
      if (mySeq !== selectSeq) return;
      acquired = Boolean(res.acquired);
      ownerUser = res.owner_user || '';
    } catch (err) {
      console.error('Ошибка захвата блокировки:', err);
      acquired = false;
      ownerUser = 'нет доступа на запись';
    }
  }

  activeNoteId = targetId;
  activeNoteReadOnly = !acquired;
  activeNoteLockOwner = ownerUser;
  activeNoteFreed = false;
  hasUnsavedChanges = false;
  lastReadOnlyStamp = `${note.id}:${note.updated_at}:${(note.content || '').length}:${(note.attachments || []).length}:${noteLinks.length}`;

  closeMobileSettings();
  closeAttachmentsMenu();
  isGraphMode = false;
  graphToggleBtn.className = 'btn btn-secondary';
  setGraphLinkMode(false);
  graphViewEl.style.display = 'none';
  graphCreatorEl.style.display = 'none';
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';

  titleInput.value = note.title || '';
  tagsInput.value = (note.tags || []).join(', ');
  loadNoteIntoSheet(note, false);
  renderNoteMeta(note);
  applyLockUI();
  if (!activeNoteReadOnly) statusEl.textContent = 'Сохранено';
  appEl.classList.add('mobile-edit');
  renderSidebarTree();
}

async function closeEditor() {
  await flushPendingSave();
  await releaseCurrentLock();
  activeNoteId = null;
  activeNoteReadOnly = false;
  activeNoteLockOwner = '';
  activeNoteFreed = false;
  closeMobileSettings();
  closeAttachmentsMenu();
  emptyStateEl.style.display = isGraphMode ? 'none' : 'flex';
  editorFieldsEl.style.display = 'none';
  appEl.classList.remove('mobile-edit');
  renderSidebarTree();
}

async function deleteCurrentNote() {
  if (!activeNoteId || activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  if (!confirm(`Удалить заметку «${current.title.trim() || 'Без названия'}»?`)) return;

  closeMobileSettings();
  clearTimeout(saveTimer);
  saveTimer = null;
  hasUnsavedChanges = false;
  const delId = activeNoteId;

  (current.attachments || []).forEach(att => imageUrlCache.delete(att.path));

  if (tauriInvoke) {
    try {
      await tauriInvoke('delete_note', { noteId: delId });
    } catch (err) {
      alert('Не удалось удалить заметку: ' + err);
      return;
    }

    const linksToDelete = noteLinks.filter(l => l.source_id === delId || l.target_id === delId);
    for (const l of linksToDelete) {
      try { await tauriInvoke('delete_link', { linkId: l.id }); } catch {}
    }

    for (const g of graphs) {
      if ((g.note_ids || []).includes(delId)) {
        g.note_ids = g.note_ids.filter(id => id !== delId);
        try { await tauriInvoke('save_graph', { graphId: g.id, json: JSON.stringify(g, null, 2) }); } catch {}
      }
    }
  }

  notes = notes.filter(n => n.id !== delId);
  noteLinks = noteLinks.filter(l => l.source_id !== delId && l.target_id !== delId);
  activeNoteId = null;
  activeNoteReadOnly = false;
  emptyStateEl.style.display = 'flex';
  editorFieldsEl.style.display = 'none';
  appEl.classList.remove('mobile-edit');
  renderTagsFilter();
  renderSidebarTree();
}

deleteBtn.onclick = deleteCurrentNote;
mobileDeleteBtn.onclick = deleteCurrentNote;

document.getElementById('backBtn').onclick = () => {
  closeMobileSettings();
  closeAttachmentsMenu();
  appEl.classList.remove('mobile-edit');
};
document.getElementById('graphBackBtn').onclick = () => {
  setGraphMode(false);
  appEl.classList.remove('mobile-edit');
};

// --- Автосохранение ---
function parseTags(str) {
  return [...new Set(str.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean))];
}

async function saveActiveNoteNow() {
  if (!activeNoteId || activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;

  current.title = titleInput.value;
  current.tags = parseTags(tagsInput.value);
  current.content = serializeCurrentNoteContent();
  current.updated_at = new Date().toISOString();
  hasUnsavedChanges = false;

  const ok = await saveNoteToDisk(current);
  if (ok) {
    statusEl.textContent = 'Сохранено';
    sortNotes();
    renderTagsFilter();
    renderSidebarTree();
    renderBreadcrumbs(current);
    renderNoteGraphsBar(current);
  }
}

async function flushPendingSave() {
  if (!hasUnsavedChanges) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  await saveActiveNoteNow();
}

function scheduleSave() {
  if (!activeNoteId || activeNoteReadOnly) return;
  hasUnsavedChanges = true;
  statusEl.textContent = 'Сохранение...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveActiveNoteNow();
  }, 400);
}

titleInput.addEventListener('input', scheduleSave);
tagsInput.addEventListener('input', scheduleSave);

// --- Закрепление ---
function updatePinButton(isPinned) {
  pinBtn.className = 'btn desktop-only ' + (isPinned ? 'btn-pinned' : 'btn-secondary');
  pinBtn.title = isPinned ? 'Открепить' : 'Закрепить заметку';
  mobilePinBtn.className = 'btn btn-sm ' + (isPinned ? 'btn-pinned' : 'btn-secondary');
  mobilePinBtn.textContent = isPinned ? '📌 Открепить' : '📌 Закрепить';
}

async function togglePinCurrentNote() {
  if (!activeNoteId || activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  current.is_pinned = !current.is_pinned;
  current.updated_at = new Date().toISOString();
  updatePinButton(current.is_pinned);
  statusEl.textContent = 'Сохранение...';
  const ok = await saveNoteToDisk(current);
  if (ok) {
    statusEl.textContent = 'Сохранено';
    sortNotes();
    renderSidebarTree();
  }
}

pinBtn.onclick = togglePinCurrentNote;
mobilePinBtn.onclick = togglePinCurrentNote;

// --- Единый WYSIWYG-редактор ---
function saveCurrentSelection() {
  if (activeNoteReadOnly) return;
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (noteEditorEl.contains(range.commonAncestorContainer)) {
      savedRange = range.cloneRange();
      lastEditableEl = noteEditorEl;
    } else {
      const box = range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer.closest('.obj-text-body')
        : range.commonAncestorContainer.parentElement?.closest('.obj-text-body');
      if (box) {
        savedRange = range.cloneRange();
        lastEditableEl = box;
      }
    }
  }
}

function restoreSelection() {
  if (activeNoteReadOnly) return;
  const target = lastEditableEl || noteEditorEl;
  target.focus();
  if (savedRange) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
}

document.addEventListener('selectionchange', saveCurrentSelection);

noteEditorEl.addEventListener('input', () => {
  if (activeNoteReadOnly) return;
  scheduleSave();
  updateSheetBounds();
  checkWikiTriggerInEditable(noteEditorEl);
});

// Чекбоксы, Wiki-ссылки и снятие выделения по клику
noteSheetEl.addEventListener('click', (e) => {
  const cb = e.target.closest('input[type="checkbox"]');
  if (cb) {
    if (activeNoteReadOnly) {
      e.preventDefault();
      return;
    }
    const row = cb.closest('.kb-check-row');
    if (row) row.classList.toggle('checked', cb.checked);
    scheduleSave();
    return;
  }

  const wiki = e.target.closest('.wiki-link');
  if (wiki) {
    e.preventDefault();
    e.stopPropagation();
    const wikiId = wiki.getAttribute('data-wiki-id');
    const wikiTitle = wiki.getAttribute('data-wiki') || wiki.textContent || '';
    const target = resolveWikiTarget({ id: wikiId || null, label: wikiTitle });
    if (target) {
      selectNote(target.id);
    } else if (wikiTitle && confirm(`Заметка «${wikiTitle}» не найдена. Создать её?`)) {
      createNote(activeNoteId, wikiTitle);
    }
    return;
  }

  const link = e.target.closest('a');
  if (link && (activeNoteReadOnly || e.ctrlKey || e.metaKey)) {
    window.open(link.href, '_blank', 'noopener,noreferrer');
    return;
  }

  if (!e.target.closest('.canvas-obj') && !e.target.closest('.arrow-label-chip') && !e.target.closest('.arrow-bend-handle') && !e.target.closest('.arrow-hit')) {
    if (selectedObjId || selectedArrowId) {
      selectedObjId = null;
      selectedArrowId = null;
      renderCanvasObjects();
      renderCanvasArrows();
      updateArrowToolbar();
    }
  }
});

noteEditorEl.addEventListener('keydown', (e) => {
  if (activeNoteReadOnly) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); applyFormat('bold'); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); applyFormat('italic'); return; }

  if (e.key === 'Enter') {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const node = sel.anchorNode;
    const checkRow = (node.nodeType === 1 ? node : node.parentElement)?.closest('.kb-check-row');
    if (checkRow) {
      e.preventDefault();
      const textSpan = checkRow.querySelector('.kb-check-text');
      if (!textSpan || textSpan.textContent.trim() === '') {
        const div = document.createElement('div');
        div.innerHTML = '<br>';
        checkRow.replaceWith(div);
        placeCaretAtStart(div);
      } else {
        const newRow = createChecklistRow('');
        checkRow.after(newRow);
        placeCaretAtStart(newRow.querySelector('.kb-check-text'));
      }
      scheduleSave();
    }
  }
});

function placeCaretAtStart(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function createChecklistRow(text) {
  const row = document.createElement('div');
  row.className = 'kb-check-row';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  const span = document.createElement('span');
  span.className = 'kb-check-text';
  span.innerHTML = text ? escapeHtml(text) : '<br>';
  row.appendChild(cb);
  row.appendChild(span);
  return row;
}

function insertHtmlAtCaret(html) {
  restoreSelection();
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const frag = document.createDocumentFragment();
  let lastNode = null;
  while (tmp.firstChild) lastNode = frag.appendChild(tmp.firstChild);
  range.insertNode(frag);
  if (lastNode) {
    const newRange = document.createRange();
    newRange.setStartAfter(lastNode);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }
}

function applyFormat(type) {
  if (activeNoteReadOnly) return;
  if (type === 'wikilink') {
    saveCurrentSelection();
    openWikiPicker(false);
    return;
  }

  restoreSelection();
  if (type === 'bold') document.execCommand('bold');
  else if (type === 'italic') document.execCommand('italic');
  else if (type === 'heading') document.execCommand('formatBlock', false, 'H2');
  else if (type === 'list') document.execCommand('insertUnorderedList');
  else if (type === 'code') {
    const selText = window.getSelection()?.toString() || 'код';
    insertHtmlAtCaret(`<pre><code>${escapeHtml(selText)}</code></pre><div><br></div>`);
  } else if (type === 'checklist') {
    const selText = window.getSelection()?.toString() || '';
    const row = createChecklistRow(selText);
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(row);
      placeCaretAtStart(row.querySelector('.kb-check-text'));
    } else {
      noteEditorEl.appendChild(row);
      placeCaretAtStart(row.querySelector('.kb-check-text'));
    }
  }
  scheduleSave();
}

formatBarEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.fmt-btn[data-fmt]')) e.preventDefault();
});
formatBarEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.fmt-btn[data-fmt]');
  if (btn) applyFormat(btn.dataset.fmt);
});

// --- Парсинг [[Wiki-ссылок]] (поддержка строковых и числовых ID) ---
function parseWikiToken(rawInner) {
  const idMatch = rawInner.match(/^(.*?)\|id:([a-zA-Z0-9_-]+)$/);
  if (idMatch) return { label: idMatch[1].trim(), id: idMatch[2] };
  return { label: rawInner.trim(), id: null };
}

function resolveWikiTarget(token) {
  if (token.id) {
    const byId = notes.find(n => n.id === String(token.id));
    if (byId) return byId;
  }
  return notes.find(n => (n.title || '').trim().toLowerCase() === token.label.toLowerCase()) || null;
}

function checkWikiTriggerInEditable(editableEl) {
  if (activeNoteReadOnly) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
  const node = sel.anchorNode;
  if (node && node.nodeType === Node.TEXT_NODE) {
    const textBefore = node.textContent.slice(0, sel.anchorOffset);
    if (textBefore.endsWith('[[')) {
      savedRange = sel.getRangeAt(0).cloneRange();
      lastEditableEl = editableEl;
      openWikiPicker(true);
    }
  }
}

function openWikiPicker(replaceBrackets = false) {
  if (activeNoteReadOnly) return;
  wikiReplaceBrackets = replaceBrackets;
  wikiPickerSearch.value = '';
  renderWikiPickerList();
  wikiPickerModal.style.display = 'flex';
  wikiPickerSearch.focus();
}

function closeWikiPicker() {
  wikiPickerModal.style.display = 'none';
  restoreSelection();
}

function renderWikiPickerList() {
  const q = wikiPickerSearch.value.trim().toLowerCase();
  wikiPickerList.innerHTML = '';

  const candidates = notes.filter(n => n.id !== activeNoteId).filter(n => {
    if (!q) return true;
    const title = (n.title || 'Без названия').toLowerCase();
    const path = getNotePathString(n).toLowerCase();
    return title.includes(q) || path.includes(q);
  });

  if (!candidates.length) {
    wikiPickerList.innerHTML = '<div style="padding:12px;color:#777;font-size:13px;text-align:center;">Заметки не найдены</div>';
    return;
  }

  candidates.forEach(n => {
    const item = document.createElement('div');
    item.className = 'picker-item';
    const title = n.title.trim() || 'Без названия';
    item.innerHTML = `<div class="picker-item-title">${escapeHtml(title)}</div><div class="picker-item-path">${escapeHtml(getNotePathString(n))}</div>`;
    item.onclick = () => {
      restoreSelection();
      const sel = window.getSelection();
      if (wikiReplaceBrackets && sel && sel.rangeCount) {
        const r = sel.getRangeAt(0);
        if (r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset >= 2) {
          r.setStart(r.startContainer, r.startOffset - 2);
          r.deleteContents();
        }
      }
      const chipHtml = `<span class="wiki-link" contenteditable="false" data-wiki-id="${escapeHtml(n.id)}" data-wiki="${escapeHtml(title)}">${escapeHtml(title)}</span>&nbsp;`;
      insertHtmlAtCaret(chipHtml);
      wikiPickerModal.style.display = 'none';
      if (lastEditableEl && lastEditableEl.classList.contains('obj-text-body')) {
        const objId = lastEditableEl.dataset.objId;
        const obj = canvasObjects.find(o => o.id === objId);
        if (obj) obj.html = getSerializedEditorHtml(lastEditableEl);
      }
      scheduleSave();
    };
    wikiPickerList.appendChild(item);
  });
}

wikiPickerSearch.addEventListener('input', renderWikiPickerList);
document.getElementById('wikiPickerCloseBtn').onclick = closeWikiPicker;
wikiPickerModal.addEventListener('click', (e) => { if (e.target === wikiPickerModal) closeWikiPicker(); });

// =========================================================================
// ПЛАВАЮЩИЕ ОБЪЕКТЫ (КАРТИНКИ, ТЕКСТОВЫЕ БЛОКИ, ИКОНКИ ФАЙЛОВ) И СТРЕЛКИ
// =========================================================================

function updateSheetBounds() {
  let maxY = Math.max(noteSheetScrollEl.clientHeight, noteEditorEl.scrollHeight);
  canvasObjects.forEach(o => { maxY = Math.max(maxY, o.y + o.h + 120); });

  noteSheetEl.style.width = `${currentPageWidth}px`;
  noteSheetEl.style.minHeight = `${Math.ceil(maxY)}px`;
  arrowsLayerEl.setAttribute('width', currentPageWidth);
  arrowsLayerEl.setAttribute('height', Math.ceil(maxY));
}

function getAnchorCoords(obj, anchor) {
  const { x, y, w, h } = obj;
  switch (anchor) {
    case 'nw': return { x, y };
    case 'n':  return { x: x + w / 2, y };
    case 'ne': return { x: x + w, y };
    case 'e':  return { x: x + w, y: y + h / 2 };
    case 'se': return { x: x + w, y: y + h };
    case 's':  return { x: x + w / 2, y: y + h };
    case 'sw': return { x, y: y + h };
    case 'w':  return { x, y: y + h / 2 };
    default:   return { x: x + w / 2, y: y + h / 2 };
  }
}

function getNearestAnchor(obj, px, py) {
  let best = 'n';
  let bestDist = Infinity;
  ANCHORS.forEach(a => {
    const pt = getAnchorCoords(obj, a);
    const d = Math.hypot(pt.x - px, pt.y - py);
    if (d < bestDist) { bestDist = d; best = a; }
  });
  return best;
}

function getSheetCoords(clientX, clientY) {
  const rect = noteSheetEl.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function addCanvasObject(obj) {
  if (activeNoteReadOnly) return;
  obj.w = Math.min(obj.w, Math.max(80, currentPageWidth - 16));
  obj.x = Math.max(4, Math.min(obj.x, currentPageWidth - obj.w - 4));
  canvasObjects.push(obj);
  selectedObjId = obj.id;
  selectedArrowId = null;
  updateArrowToolbar();
  renderCanvasObjects();
  renderCanvasArrows();
  updateSheetBounds();
  scheduleSave();
}

addTextBlockBtn.onclick = () => {
  if (!activeNoteId || activeNoteReadOnly) return;
  const scrollY = noteSheetScrollEl.scrollTop;
  const offset = (canvasObjects.length % 5) * 24;
  addCanvasObject({
    id: uid('obj'),
    type: 'text',
    x: 24 + offset,
    y: Math.round(scrollY + 48 + offset),
    w: 220,
    h: 110,
    html: ''
  });
};

function placeAttachmentOnSheet(att) {
  if (!activeNoteId || activeNoteReadOnly) return;
  const scrollY = noteSheetScrollEl.scrollTop;
  const offset = (canvasObjects.length % 5) * 26;
  const isImg = isImageFile(att.name);
  addCanvasObject({
    id: uid('obj'),
    type: isImg ? 'image' : 'file',
    x: 24 + offset,
    y: Math.round(scrollY + 48 + offset),
    w: isImg ? Math.min(260, currentPageWidth - 40) : 110,
    h: isImg ? 180 : 110,
    path: att.path,
    name: att.name,
    size: att.size || 0,
    mime: att.mime || '',
    ratioApplied: false
  });
  closeAttachmentsMenu();
}

function deleteCanvasObject(objId) {
  if (activeNoteReadOnly) return;
  canvasObjects = canvasObjects.filter(o => o.id !== objId);
  canvasArrows = canvasArrows.filter(a => a.fromId !== objId && a.toId !== objId);
  if (selectedObjId === objId) selectedObjId = null;
  if (selectedArrowId && !canvasArrows.some(a => a.id === selectedArrowId)) selectedArrowId = null;
  updateArrowToolbar();
  renderCanvasObjects();
  renderCanvasArrows();
  updateSheetBounds();
  scheduleSave();
}

function setArrowConnectMode(enabled, startInfo = null) {
  if (enabled && activeNoteReadOnly) return;
  isArrowConnectMode = enabled;
  arrowConnectStart = startInfo;
  arrowModeBtn.classList.toggle('active', enabled);
  noteSheetEl.classList.toggle('show-anchors', enabled);

  if (!enabled) {
    canvasHintEl.style.display = 'none';
  } else {
    canvasHintEl.style.display = 'block';
    canvasHintEl.textContent = startInfo
      ? 'Теперь выбери синюю точку на ВТОРОМ объекте (или нажми ↗ для отмены).'
      : 'Режим стрелки: нажми на синюю точку ПЕРВОГО объекта, затем на точку ВТОРОГО (или потяни из точки).';
  }
  renderCanvasObjects();
}

arrowModeBtn.onclick = () => {
  if (activeNoteReadOnly) return;
  if (canvasObjects.length < 2) {
    alert('Добавь на лист хотя бы 2 объекта (картинку, текстовый блок или файл), чтобы соединить их стрелкой.');
    return;
  }
  setArrowConnectMode(!isArrowConnectMode);
};

function createCanvasArrow(fromId, fromAnchor, toId, toAnchor) {
  if (activeNoteReadOnly || fromId === toId) return;
  const arr = {
    id: uid('arr'),
    fromId,
    fromAnchor,
    toId,
    toAnchor,
    cx: 0,
    cy: -24,
    label: '',
    color: '#3b82f6'
  };
  canvasArrows.push(arr);
  selectedArrowId = arr.id;
  selectedObjId = null;
  setArrowConnectMode(false);
  updateArrowToolbar();
  renderCanvasObjects();
  renderCanvasArrows();
  scheduleSave();
}

function selectObject(objId) {
  selectedObjId = objId;
  selectedArrowId = null;
  updateArrowToolbar();
  document.querySelectorAll('.canvas-obj').forEach(n => n.classList.toggle('selected', n.dataset.objId === objId));
  renderCanvasArrows();
}

function renderCanvasObjects() {
  objectsLayerEl.innerHTML = '';

  canvasObjects.forEach(obj => {
    const el = document.createElement('div');
    el.className = `canvas-obj canvas-obj-${obj.type}` + (obj.id === selectedObjId ? ' selected' : '');
    el.dataset.objId = obj.id;
    el.style.left = `${obj.x}px`;
    el.style.top = `${obj.y}px`;
    el.style.width = `${obj.w}px`;
    el.style.height = `${obj.h}px`;

    // Мини-панель действий при выделении
    const tb = document.createElement('div');
    tb.className = 'obj-toolbar';

    if (obj.type === 'image') {
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'obj-tb-btn';
      viewBtn.textContent = '👁 Просмотр';
      viewBtn.onpointerdown = (e) => e.stopPropagation();
      viewBtn.onclick = async (e) => {
        e.stopPropagation();
        const url = await getAttachmentDataUrl(obj.path, obj.name, obj.mime);
        if (url) openLightbox(url, obj.name, obj.path);
      };
      tb.appendChild(viewBtn);
    } else if (obj.type === 'file') {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'obj-tb-btn';
      openBtn.textContent = '👁 Открыть';
      openBtn.onpointerdown = (e) => e.stopPropagation();
      openBtn.onclick = (e) => {
        e.stopPropagation();
        openAttachment({ path: obj.path, name: obj.name });
      };
      tb.appendChild(openBtn);
    }

    if (!activeNoteReadOnly) {
      const linkBtn = document.createElement('button');
      linkBtn.type = 'button';
      linkBtn.className = 'obj-tb-btn';
      linkBtn.textContent = '↗ Стрелка';
      linkBtn.onpointerdown = (e) => e.stopPropagation();
      linkBtn.onclick = (e) => {
        e.stopPropagation();
        if (canvasObjects.length < 2) {
          alert('Нужен хотя бы ещё один объект на листе.');
          return;
        }
        setArrowConnectMode(true, { objId: obj.id, anchor: 'e' });
      };
      tb.appendChild(linkBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'obj-tb-btn del';
      delBtn.textContent = '×';
      delBtn.title = 'Убрать с листа';
      delBtn.onpointerdown = (e) => e.stopPropagation();
      delBtn.onclick = (e) => { e.stopPropagation(); deleteCanvasObject(obj.id); };
      tb.appendChild(delBtn);
    }

    if (tb.children.length > 0) {
      el.appendChild(tb);
    }

    // Содержимое объекта
    if (obj.type === 'image') {
      const img = document.createElement('img');
      img.alt = obj.name || '';
      img.draggable = false;
      img.onload = () => {
        if (img.naturalWidth && img.naturalHeight) {
          const ratio = img.naturalWidth / img.naturalHeight;
          obj.ratio = ratio;
          if (!obj.ratioApplied) {
            obj.ratioApplied = true;
            obj.h = Math.max(60, Math.round(obj.w / ratio));
            el.style.height = `${obj.h}px`;
            renderCanvasArrows();
            updateSheetBounds();
          }
        }
      };
      getAttachmentDataUrl(obj.path, obj.name, obj.mime).then(url => { if (url) img.src = url; });
      el.appendChild(img);
      el.addEventListener('dblclick', async (e) => {
        e.stopPropagation();
        const url = await getAttachmentDataUrl(obj.path, obj.name, obj.mime);
        if (url) openLightbox(url, obj.name, obj.path);
      });
      attachMoveHandler(el, el, obj);
    } else if (obj.type === 'file') {
      const icon = document.createElement('div');
      icon.className = 'obj-file-icon';
      icon.textContent = getFileIcon(obj.name);
      const ext = document.createElement('div');
      ext.className = 'obj-file-ext';
      ext.textContent = getFileExt(obj.name);
      const nameDiv = document.createElement('div');
      nameDiv.className = 'obj-file-name';
      nameDiv.textContent = obj.name || 'Файл';
      el.appendChild(icon);
      el.appendChild(ext);
      el.appendChild(nameDiv);
      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        openAttachment({ path: obj.path, name: obj.name });
      });
      attachMoveHandler(el, el, obj);
    } else if (obj.type === 'text') {
      const dragBar = document.createElement('div');
      dragBar.className = 'obj-drag-bar';
      dragBar.title = activeNoteReadOnly ? 'Только чтение' : 'Сначала выдели блок, затем тяни за верхнюю полосу';
      const body = document.createElement('div');
      body.className = 'obj-text-body';
      body.dataset.objId = obj.id;
      body.contentEditable = activeNoteReadOnly ? 'false' : 'true';
      body.innerHTML = sanitizeRichHtml(obj.html || '');
      body.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.disabled = activeNoteReadOnly; });

      body.addEventListener('pointerup', () => {
        if (!activeNoteReadOnly && selectedObjId !== obj.id) {
          selectObject(obj.id);
        }
      });
      body.addEventListener('input', () => {
        if (activeNoteReadOnly) return;
        obj.html = getSerializedEditorHtml(body);
        scheduleSave();
        checkWikiTriggerInEditable(body);
      });
      el.appendChild(dragBar);
      el.appendChild(body);
      attachMoveHandler(dragBar, el, obj);
    }

    if (!activeNoteReadOnly) {
      ['nw', 'ne', 'sw', 'se'].forEach(corner => {
        const rh = document.createElement('div');
        rh.className = `resize-handle rh-${corner}`;
        attachResizeHandler(rh, el, obj, corner);
        el.appendChild(rh);
      });

      ANCHORS.forEach(anchor => {
        const dot = document.createElement('div');
        dot.className = `anchor-dot a-${anchor}`;
        if (arrowConnectStart && arrowConnectStart.objId === obj.id && arrowConnectStart.anchor === anchor) {
          dot.classList.add('active-anchor');
        }
        dot.dataset.objId = obj.id;
        dot.dataset.anchor = anchor;
        attachAnchorHandler(dot, obj, anchor);
        el.appendChild(dot);
      });
    }

    objectsLayerEl.appendChild(el);
  });
}

// Выбор кликом, перемещение после выделения (в режиме чтения — только выбор для просмотра)
function attachMoveHandler(handleEl, objEl, obj) {
  handleEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.resize-handle') || e.target.closest('.anchor-dot') || e.target.closest('.obj-toolbar')) return;
    if (isArrowConnectMode) return;

    if (activeNoteReadOnly) {
      if (obj.type !== 'text') selectObject(obj.id);
      return;
    }

    if (selectedObjId !== obj.id) {
      const downX = e.clientX;
      const downY = e.clientY;
      const downTime = Date.now();

      const onTapUp = (ev) => {
        window.removeEventListener('pointerup', onTapUp);
        window.removeEventListener('pointercancel', onTapCancel);
        if (Math.hypot(ev.clientX - downX, ev.clientY - downY) < 10 && (Date.now() - downTime) < 500) {
          selectObject(obj.id);
        }
      };
      const onTapCancel = () => {
        window.removeEventListener('pointerup', onTapUp);
        window.removeEventListener('pointercancel', onTapCancel);
      };

      window.addEventListener('pointerup', onTapUp);
      window.addEventListener('pointercancel', onTapCancel);
      return;
    }

    e.stopPropagation();
    e.preventDefault();

    isInteracting = true;
    let moved = false;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = obj.x;
    const origY = obj.y;
    const maxX = Math.max(4, currentPageWidth - obj.w - 4);
    handleEl.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      moved = true;
      obj.x = Math.max(4, Math.min(maxX, Math.round(origX + dx)));
      obj.y = Math.max(4, Math.round(origY + dy));
      objEl.style.left = `${obj.x}px`;
      objEl.style.top = `${obj.y}px`;
      renderCanvasArrows();
    };

    const onUp = () => {
      isInteracting = false;
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onUp);
      handleEl.removeEventListener('pointercancel', onUp);
      if (moved) {
        updateSheetBounds();
        scheduleSave();
      }
    };

    handleEl.addEventListener('pointermove', onMove);
    handleEl.addEventListener('pointerup', onUp);
    handleEl.addEventListener('pointercancel', onUp);
  });
}

// Изменение размера за уголки (для картинок — строго с сохранением пропорций)
function attachResizeHandler(handleEl, objEl, obj, corner) {
  handleEl.addEventListener('pointerdown', (e) => {
    if (activeNoteReadOnly) return;
    e.stopPropagation();
    e.preventDefault();
    isInteracting = true;
    let resized = false;
    const startX = e.clientX;
    const startY = e.clientY;
    const { x: origX, y: origY, w: origW, h: origH } = obj;
    const minSize = obj.type === 'file' ? 74 : 80;
    const imgRatio = obj.type === 'image' ? (obj.ratio || (origW / origH)) : null;
    handleEl.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!resized && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      resized = true;
      let nx = origX, ny = origY, nw = origW, nh = origH;

      if (imgRatio) {
        const rightEdge = origX + origW;
        const bottomEdge = origY + origH;
        const maxW = corner.includes('e') ? (currentPageWidth - origX - 4) : (rightEdge - 4);
        const rawW = corner.includes('e') ? (origW + dx) : (origW - dx);

        nw = Math.max(minSize, Math.min(maxW, rawW));
        nh = nw / imgRatio;

        if (nh < minSize) {
          nh = minSize;
          nw = Math.min(maxW, nh * imgRatio);
        }
        if (corner.includes('n') && bottomEdge - nh < 4) {
          nh = Math.max(minSize, bottomEdge - 4);
          nw = Math.min(maxW, nh * imgRatio);
        }

        nx = corner.includes('w') ? (rightEdge - nw) : origX;
        ny = corner.includes('n') ? (bottomEdge - nh) : origY;
      } else {
        if (corner.includes('e')) {
          nw = Math.max(minSize, Math.min(currentPageWidth - origX - 4, origW + dx));
        }
        if (corner.includes('s')) {
          nh = Math.max(minSize, origH + dy);
        }
        if (corner.includes('w')) {
          const rightEdge = origX + origW;
          nx = Math.max(4, Math.min(rightEdge - minSize, origX + dx));
          nw = rightEdge - nx;
        }
        if (corner.includes('n')) {
          const bottomEdge = origY + origH;
          ny = Math.max(4, Math.min(bottomEdge - minSize, origY + dy));
          nh = bottomEdge - ny;
        }
      }

      obj.x = Math.round(nx);
      obj.y = Math.round(ny);
      obj.w = Math.round(nw);
      obj.h = Math.round(nh);

      objEl.style.left = `${obj.x}px`;
      objEl.style.top = `${obj.y}px`;
      objEl.style.width = `${obj.w}px`;
      objEl.style.height = `${obj.h}px`;
      renderCanvasArrows();
    };

    const onUp = () => {
      isInteracting = false;
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onUp);
      handleEl.removeEventListener('pointercancel', onUp);
      if (resized) {
        updateSheetBounds();
        scheduleSave();
      }
    };

    handleEl.addEventListener('pointermove', onMove);
    handleEl.addEventListener('pointerup', onUp);
    handleEl.addEventListener('pointercancel', onUp);
  });
}

function attachAnchorHandler(dotEl, obj, anchor) {
  dotEl.addEventListener('pointerdown', (e) => {
    if (activeNoteReadOnly) return;
    e.stopPropagation();
    e.preventDefault();

    if (isArrowConnectMode && arrowConnectStart && arrowConnectStart.objId !== obj.id) {
      createCanvasArrow(arrowConnectStart.objId, arrowConnectStart.anchor, obj.id, anchor);
      return;
    }

    isInteracting = true;
    const startPt = getAnchorCoords(obj, anchor);
    let moved = false;
    noteSheetEl.classList.add('show-anchors');
    dotEl.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const cur = getSheetCoords(ev.clientX, ev.clientY);
      if (Math.hypot(cur.x - startPt.x, cur.y - startPt.y) > 8) moved = true;
      if (moved) renderCanvasArrows({ x1: startPt.x, y1: startPt.y, x2: cur.x, y2: cur.y });
    };

    const onUp = (ev) => {
      isInteracting = false;
      dotEl.removeEventListener('pointermove', onMove);
      dotEl.removeEventListener('pointerup', onUp);
      dotEl.removeEventListener('pointercancel', onUp);

      if (!moved) {
        setArrowConnectMode(true, { objId: obj.id, anchor });
        renderCanvasArrows();
        return;
      }

      const endPt = getSheetCoords(ev.clientX, ev.clientY);
      let targetObj = null;
      for (const cand of canvasObjects) {
        if (cand.id === obj.id) continue;
        if (endPt.x >= cand.x - 24 && endPt.x <= cand.x + cand.w + 24 &&
            endPt.y >= cand.y - 24 && endPt.y <= cand.y + cand.h + 24) {
          targetObj = cand;
          break;
        }
      }

      if (targetObj) {
        const targetAnchor = getNearestAnchor(targetObj, endPt.x, endPt.y);
        createCanvasArrow(obj.id, anchor, targetObj.id, targetAnchor);
      } else {
        if (!isArrowConnectMode) noteSheetEl.classList.remove('show-anchors');
        renderCanvasArrows();
      }
    };

    dotEl.addEventListener('pointermove', onMove);
    dotEl.addEventListener('pointerup', onUp);
    dotEl.addEventListener('pointercancel', onUp);
  });
}

// --- Отрисовка изогнутых SVG-стрелок, подписей и плавной ручки изгиба ---
function renderCanvasArrows(tempLine = null) {
  const objMap = new Map(canvasObjects.map(o => [o.id, o]));
  const ns = 'http://www.w3.org/2000/svg';
  arrowsLayerEl.innerHTML = '';
  arrowLabelsLayerEl.innerHTML = '';

  const defs = document.createElementNS(ns, 'defs');
  const colors = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#9ca3af'];
  colors.forEach(col => {
    const marker = document.createElementNS(ns, 'marker');
    marker.setAttribute('id', `ah_${col.slice(1)}`);
    marker.setAttribute('markerWidth', '10');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '4');
    marker.setAttribute('orient', 'auto');
    const poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', '0 0, 10 4, 0 8');
    poly.setAttribute('fill', col);
    marker.appendChild(poly);
    defs.appendChild(marker);
  });
  arrowsLayerEl.appendChild(defs);

  canvasArrows.forEach(arr => {
    const fromObj = objMap.get(arr.fromId);
    const toObj = objMap.get(arr.toId);
    if (!fromObj || !toObj) return;

    const p1 = getAnchorCoords(fromObj, arr.fromAnchor);
    const p2 = getAnchorCoords(toObj, arr.toAnchor);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const cx = mx + (arr.cx || 0);
    const cy = my + (arr.cy || 0);
    const d = `M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`;
    const col = arr.color || '#3b82f6';
    const isSel = arr.id === selectedArrowId && !activeNoteReadOnly;

    const hit = document.createElementNS(ns, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'arrow-hit');
    hit.addEventListener('pointerdown', (e) => {
      if (activeNoteReadOnly) return;
      e.stopPropagation();
      selectArrow(arr.id);
    });
    arrowsLayerEl.appendChild(hit);

    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'arrow-path');
    path.setAttribute('stroke', col);
    path.setAttribute('stroke-width', isSel ? '3.5' : '2.2');
    path.setAttribute('marker-end', `url(#ah_${col.slice(1)})`);
    arrowsLayerEl.appendChild(path);

    const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
    const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;

    let labelChip = null;
    if (arr.label && arr.label.trim()) {
      labelChip = document.createElement('div');
      labelChip.className = 'arrow-label-chip' + (isSel ? ' selected' : '');
      labelChip.textContent = arr.label;
      labelChip.style.left = `${midX}px`;
      labelChip.style.top = `${midY - 12}px`;
      labelChip.addEventListener('pointerdown', (e) => {
        if (activeNoteReadOnly) return;
        e.stopPropagation();
        selectArrow(arr.id);
      });
      arrowLabelsLayerEl.appendChild(labelChip);
    }

    if (isSel) {
      const bend = document.createElement('div');
      bend.className = 'arrow-bend-handle';
      bend.title = 'Потяни, чтобы изогнуть стрелку';
      bend.style.left = `${midX}px`;
      bend.style.top = `${midY}px`;
      bend.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        isInteracting = true;
        let bent = false;
        bend.setPointerCapture(e.pointerId);

        const onMove = (ev) => {
          bent = true;
          const pt = getSheetCoords(ev.clientX, ev.clientY);
          const clampedX = Math.max(4, Math.min(currentPageWidth - 4, pt.x));
          const clampedY = Math.max(4, pt.y);
          arr.cx = Math.round(2 * (clampedX - mx));
          arr.cy = Math.round(2 * (clampedY - my));

          const newCx = mx + arr.cx;
          const newCy = my + arr.cy;
          const newD = `M ${p1.x} ${p1.y} Q ${newCx} ${newCy} ${p2.x} ${p2.y}`;
          path.setAttribute('d', newD);
          hit.setAttribute('d', newD);

          const newMidX = 0.25 * p1.x + 0.5 * newCx + 0.25 * p2.x;
          const newMidY = 0.25 * p1.y + 0.5 * newCy + 0.25 * p2.y;
          bend.style.left = `${newMidX}px`;
          bend.style.top = `${newMidY}px`;
          if (labelChip) {
            labelChip.style.left = `${newMidX}px`;
            labelChip.style.top = `${newMidY - 12}px`;
          }
        };

        const onUp = () => {
          isInteracting = false;
          bend.removeEventListener('pointermove', onMove);
          bend.removeEventListener('pointerup', onUp);
          bend.removeEventListener('pointercancel', onUp);
          if (bent) scheduleSave();
        };

        bend.addEventListener('pointermove', onMove);
        bend.addEventListener('pointerup', onUp);
        bend.addEventListener('pointercancel', onUp);
      });
      arrowLabelsLayerEl.appendChild(bend);
    }
  });

  if (tempLine) {
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', `M ${tempLine.x1} ${tempLine.y1} L ${tempLine.x2} ${tempLine.y2}`);
    line.setAttribute('stroke', '#f59e0b');
    line.setAttribute('stroke-width', '2.5');
    line.setAttribute('stroke-dasharray', '6 4');
    line.setAttribute('fill', 'none');
    line.setAttribute('marker-end', 'url(#ah_f59e0b)');
    arrowsLayerEl.appendChild(line);
  }
}

function selectArrow(arrowId) {
  if (activeNoteReadOnly) return;
  selectedArrowId = arrowId;
  selectedObjId = null;
  renderCanvasObjects();
  renderCanvasArrows();
  updateArrowToolbar();
}

function updateArrowToolbar() {
  const arr = !activeNoteReadOnly ? canvasArrows.find(a => a.id === selectedArrowId) : null;
  if (!arr) {
    arrowToolbarEl.style.display = 'none';
    return;
  }
  arrowToolbarEl.style.display = 'flex';
  arrowLabelInput.value = arr.label || '';
  arrowColorsEl.querySelectorAll('.color-dot').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === (arr.color || '#3b82f6'));
  });
}

arrowLabelInput.addEventListener('input', () => {
  if (activeNoteReadOnly) return;
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
  if (!arr) return;
  arr.label = arrowLabelInput.value;
  renderCanvasArrows();
  scheduleSave();
});

arrowColorsEl.addEventListener('click', (e) => {
  if (activeNoteReadOnly) return;
  const btn = e.target.closest('.color-dot');
  if (!btn) return;
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
  if (!arr) return;
  arr.color = btn.dataset.color;
  updateArrowToolbar();
  renderCanvasArrows();
  scheduleSave();
});

document.getElementById('arrowStraightBtn').onclick = () => {
  if (activeNoteReadOnly) return;
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
  if (!arr) return;
  arr.cx = 0;
  arr.cy = 0;
  renderCanvasArrows();
  scheduleSave();
};

document.getElementById('arrowDeleteBtn').onclick = () => {
  if (!selectedArrowId || activeNoteReadOnly) return;
  canvasArrows = canvasArrows.filter(a => a.id !== selectedArrowId);
  selectedArrowId = null;
  updateArrowToolbar();
  renderCanvasArrows();
  scheduleSave();
};

document.getElementById('arrowDoneBtn').onclick = () => {
  selectedArrowId = null;
  updateArrowToolbar();
  renderCanvasArrows();
};

// --- Компактный выпадающий список файлов (локальное хранилище Tauri) ---
function renderAttachmentsDropdown(attachments) {
  attDropdownCountEl.textContent = attachments.length;
  mobileAttCountEl.textContent = attachments.length;
  attDropdownMenuEl.innerHTML = '';

  if (!activeNoteReadOnly) {
    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'att-upload-btn';
    uploadBtn.textContent = '+ Добавить файл или картинку';
    uploadBtn.onclick = () => {
      closeAttachmentsMenu();
      fileInput.click();
    };
    attDropdownMenuEl.appendChild(uploadBtn);
  }

  if (!attachments.length) {
    const empty = document.createElement('div');
    empty.className = 'att-empty';
    empty.textContent = activeNoteReadOnly
      ? 'Прикреплённых файлов нет.'
      : 'Файлов пока нет. Можно также перетащить файл или вставить скриншот (Ctrl+V).';
    attDropdownMenuEl.appendChild(empty);
    return;
  }

  attachments.forEach(att => {
    const item = document.createElement('div');
    item.className = 'att-menu-item';

    if (isImageFile(att.name)) {
      const thumb = document.createElement('img');
      thumb.className = 'att-thumb';
      thumb.alt = att.name;
      getAttachmentDataUrl(att.path, att.name, att.mime).then(url => { if (url) thumb.src = url; });
      item.appendChild(thumb);
    } else {
      const iconBox = document.createElement('div');
      iconBox.className = 'att-thumb';
      iconBox.textContent = getFileIcon(att.name);
      item.appendChild(iconBox);
    }

    const info = document.createElement('div');
    info.className = 'att-item-info';
    info.innerHTML = `<div class="att-item-name" title="${escapeHtml(att.name)}">${escapeHtml(att.name)}</div><div class="att-item-meta">${formatSize(att.size)}</div>`;
    item.appendChild(info);

    const btns = document.createElement('div');
    btns.className = 'att-item-btns';

    if (!activeNoteReadOnly) {
      const placeBtn = document.createElement('button');
      placeBtn.type = 'button';
      placeBtn.className = 'att-mini-btn';
      placeBtn.textContent = '+ На лист';
      placeBtn.title = 'Разместить на заметке';
      placeBtn.onclick = () => placeAttachmentOnSheet(att);
      btns.appendChild(placeBtn);
    }

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'att-mini-btn';
    viewBtn.textContent = '👁';
    viewBtn.title = 'Открыть';
    viewBtn.onclick = async () => {
      closeAttachmentsMenu();
      if (isImageFile(att.name)) {
        const url = await getAttachmentDataUrl(att.path, att.name, att.mime);
        if (url) openLightbox(url, att.name, att.path);
      } else {
        openAttachment(att);
      }
    };
    btns.appendChild(viewBtn);

    if (!activeNoteReadOnly) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'att-mini-btn del';
      delBtn.textContent = '×';
      delBtn.title = 'Удалить файл';
      delBtn.onclick = () => removeAttachment(att);
      btns.appendChild(delBtn);
    }

    item.appendChild(btns);
    attDropdownMenuEl.appendChild(item);
  });
}

async function openAttachment(att) {
  if (!tauriInvoke) return;
  try {
    await tauriInvoke('open_file', { relPath: att.path });
  } catch (err) {
    alert('Не удалось открыть файл: ' + err);
  }
}

async function removeAttachment(att) {
  if (!activeNoteId || activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;

  imageUrlCache.delete(att.path);
  if (tauriInvoke) {
    try { await tauriInvoke('delete_file', { relPath: att.path }); } catch {}
  }

  current.attachments = (current.attachments || []).filter(a => a.path !== att.path);

  const removedObjIds = new Set(canvasObjects.filter(o => o.path === att.path).map(o => o.id));
  if (removedObjIds.size > 0) {
    canvasObjects = canvasObjects.filter(o => !removedObjIds.has(o.id));
    canvasArrows = canvasArrows.filter(a => !removedObjIds.has(a.fromId) && !removedObjIds.has(a.toId));
    if (selectedObjId && removedObjIds.has(selectedObjId)) selectedObjId = null;
    if (selectedArrowId && !canvasArrows.some(a => a.id === selectedArrowId)) selectedArrowId = null;
    updateArrowToolbar();
    renderCanvasObjects();
    renderCanvasArrows();
    updateSheetBounds();
  }

  current.content = serializeCurrentNoteContent();
  current.updated_at = new Date().toISOString();
  hasUnsavedChanges = false;
  await saveNoteToDisk(current);
  statusEl.textContent = 'Сохранено';
  renderAttachmentsDropdown(current.attachments);
  renderSidebarTree();
}

async function uploadFiles(fileList, autoPlaceOnSheet = false) {
  if (!activeNoteId || activeNoteReadOnly || !fileList.length) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;

  const files = Array.from(fileList);
  current.attachments = current.attachments || [];
  const newlyUploaded = [];
  uploadProgressEl.classList.add('visible');

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
    const safePath = `${current.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;

    uploadProgressNameEl.textContent = files.length > 1
      ? `Копирование (${i + 1}/${files.length}): ${file.name}`
      : `Копирование: ${file.name}`;
    uploadProgressPercentEl.textContent = '50%';
    uploadProgressFillEl.style.width = '50%';

    try {
      const base64 = await fileToBase64(file);
      if (tauriInvoke) {
        await tauriInvoke('save_file', { relPath: safePath, dataBase64: base64 });
      }
      if (isImageFile(file.name)) {
        imageUrlCache.set(safePath, `data:${guessMime(file.name, file.type)};base64,${base64}`);
      }
      const att = { name: file.name, path: safePath, size: file.size, mime: file.type || '' };
      current.attachments.push(att);
      newlyUploaded.push(att);
      uploadProgressPercentEl.textContent = '100%';
      uploadProgressFillEl.style.width = '100%';
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'Ошибка сохранения файла';
    }
  }

  uploadProgressEl.classList.remove('visible');

  if (autoPlaceOnSheet) {
    newlyUploaded.forEach(att => placeAttachmentOnSheet(att));
  }

  clearTimeout(saveTimer);
  saveTimer = null;
  current.content = serializeCurrentNoteContent();
  current.updated_at = new Date().toISOString();
  hasUnsavedChanges = false;
  await saveNoteToDisk(current);
  statusEl.textContent = 'Сохранено';
  renderAttachmentsDropdown(current.attachments);
  renderSidebarTree();
}

fileInput.addEventListener('change', () => {
  uploadFiles(fileInput.files, false);
  fileInput.value = '';
});

// Drag & Drop на область редактора (сразу размещает на лист)
let dragCounter = 0;
editorFieldsEl.addEventListener('dragenter', (e) => {
  if (activeNoteReadOnly || !e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragCounter++;
  editorFieldsEl.classList.add('drag-over');
});
editorFieldsEl.addEventListener('dragover', (e) => {
  if (!activeNoteReadOnly && e.dataTransfer?.types?.includes('Files')) e.preventDefault();
});
editorFieldsEl.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) { dragCounter = 0; editorFieldsEl.classList.remove('drag-over'); }
});
editorFieldsEl.addEventListener('drop', (e) => {
  if (activeNoteReadOnly) return;
  e.preventDefault();
  dragCounter = 0;
  editorFieldsEl.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files, true);
});

// Вставка скриншотов через Ctrl + V (сразу помещает на лист)
document.addEventListener('paste', (e) => {
  if (!activeNoteId || activeNoteReadOnly || isGraphMode) return;
  const items = e.clipboardData?.items;
  if (!items) return;

  const pastedFiles = [];
  for (const item of items) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) {
        const now = new Date();
        const stamp = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
        const ext = file.type.split('/')[1] || 'png';
        const namedFile = new File([file], file.name && file.name !== 'image.png' ? file.name : `screenshot_${stamp}.${ext}`, { type: file.type });
        pastedFiles.push(namedFile);
      }
    }
  }
  if (pastedFiles.length) {
    e.preventDefault();
    uploadFiles(pastedFiles, true);
  }
});

// --- Явные зависимости и обратные ссылки ---
const RELATION_LABELS = {
  depends_on: 'Зависит от',
  blocks: 'Блокирует',
  related: 'Связано с'
};

function renderLinksPanel(note) {
  linkTargetSelect.innerHTML = '';
  notes.filter(n => n.id !== note.id).forEach(n => {
    const opt = document.createElement('option');
    opt.value = n.id;
    opt.textContent = `${n.title.trim() || 'Без названия'} (${getNotePathString(n)})`;
    linkTargetSelect.appendChild(opt);
  });

  linksListEl.innerHTML = '';

  noteLinks.filter(l => l.source_id === note.id).forEach(l => {
    const target = notes.find(n => n.id === l.target_id);
    if (target) appendLinkChip(RELATION_LABELS[l.relation_type] || l.relation_type, target, l.id);
  });

  noteLinks.filter(l => l.target_id === note.id).forEach(l => {
    const source = notes.find(n => n.id === l.source_id);
    if (!source) return;
    const revLabel = l.relation_type === 'depends_on' ? 'Нужна для' : (l.relation_type === 'blocks' ? 'Заблокирована' : 'Связано с');
    appendLinkChip(`← ${revLabel}`, source, l.id);
  });

  notes.forEach(other => {
    if (other.id === note.id) return;
    const targets = extractWikiTargetsFromNote(other);
    if (targets.some(t => t.id === note.id)) appendLinkChip('← Упоминается в', other, null);
  });

  if (!linksListEl.children.length) {
    const empty = document.createElement('span');
    empty.style.cssText = 'color: #666; font-size: 12px;';
    empty.textContent = 'Связей пока нет';
    linksListEl.appendChild(empty);
  }
}

function appendLinkChip(label, targetNote, linkId) {
  const chip = document.createElement('div');
  chip.className = 'link-chip';

  const typeSpan = document.createElement('span');
  typeSpan.className = 'link-chip-type';
  typeSpan.textContent = label + ':';

  const targetSpan = document.createElement('span');
  targetSpan.className = 'link-chip-target';
  targetSpan.textContent = targetNote.title.trim() || 'Без названия';
  targetSpan.onclick = () => selectNote(targetNote.id);

  chip.appendChild(typeSpan);
  chip.appendChild(targetSpan);

  if (linkId && !activeNoteReadOnly) {
    const delBtn = document.createElement('button');
    delBtn.className = 'link-chip-del';
    delBtn.textContent = '×';
    delBtn.title = 'Удалить связь';
    delBtn.onclick = async () => {
      if (tauriInvoke) await tauriInvoke('delete_link', { linkId });
      noteLinks = noteLinks.filter(l => l.id !== linkId);
      const current = notes.find(n => n.id === activeNoteId);
      if (current) renderLinksPanel(current);
    };
    chip.appendChild(delBtn);
  }

  linksListEl.appendChild(chip);
}

async function createNoteLink(sourceId, targetId, relationType) {
  const src = String(sourceId);
  const tgt = String(targetId);
  if (src === tgt) return;
  const exists = noteLinks.some(l => l.source_id === src && l.target_id === tgt && l.relation_type === relationType);
  if (exists) return;

  const newLink = {
    id: uid('l'),
    source_id: src,
    target_id: tgt,
    relation_type: relationType,
    created_at: new Date().toISOString()
  };
  if (tauriInvoke) {
    await tauriInvoke('save_link', { linkId: newLink.id, json: JSON.stringify(newLink, null, 2) });
  }
  noteLinks.push(newLink);

  if (isGraphMode) {
    lastGraphSignature = buildGraphSignature();
    renderGraph();
  } else if (activeNoteId) {
    const current = notes.find(n => n.id === activeNoteId);
    if (current) renderLinksPanel(current);
  }
}

addLinkBtn.onclick = async () => {
  if (!activeNoteId || activeNoteReadOnly || !linkTargetSelect.value) return;
  await createNoteLink(activeNoteId, linkTargetSelect.value, linkTypeSelect.value);
};

// --- Несколько графов ---
function setGraphLinkMode(enabled) {
  isGraphLinkMode = enabled;
  graphLinkSourceId = null;
  graphLinkModeBtn.className = 'btn btn-sm ' + (enabled ? 'btn-active' : 'btn-secondary');
  updateGraphHint();
}

function updateGraphHint() {
  if (!isGraphLinkMode) { graphHintEl.style.display = 'none'; return; }
  graphHintEl.style.display = 'block';
  if (!graphLinkSourceId) {
    graphHintEl.textContent = `Режим связывания (${RELATION_LABELS[graphLinkTypeSelect.value]}): кликни по ПЕРВОЙ заметке. Клик по оранжевой стрелке удаляет связь.`;
  } else {
    const src = notes.find(n => n.id === graphLinkSourceId);
    graphHintEl.textContent = `Выбрана «${src?.title.trim() || 'Без названия'}» → кликни по ВТОРОЙ заметке.`;
  }
}

graphLinkModeBtn.onclick = () => setGraphLinkMode(!isGraphLinkMode);
graphLinkTypeSelect.addEventListener('change', updateGraphHint);

async function setGraphMode(enabled) {
  if (enabled) {
    await flushPendingSave();
    await releaseCurrentLock();
    closeMobileSettings();
    closeAttachmentsMenu();
    isGraphMode = true;
    graphToggleBtn.className = 'btn btn-active';
    graphViewEl.style.display = 'flex';
    editorFieldsEl.style.display = 'none';
    emptyStateEl.style.display = 'none';
    appEl.classList.add('mobile-edit');
    await syncFromDisk(true);
  } else {
    isGraphMode = false;
    graphToggleBtn.className = 'btn btn-secondary';
    setGraphLinkMode(false);
    graphViewEl.style.display = 'none';
    graphCreatorEl.style.display = 'none';
    if (activeNoteId) {
      await selectNote(activeNoteId, true);
    } else {
      emptyStateEl.style.display = 'flex';
    }
  }
}

graphToggleBtn.onclick = () => setGraphMode(!isGraphMode);
document.getElementById('closeGraphBtn').onclick = () => {
  setGraphMode(false);
  if (window.innerWidth <= 760) appEl.classList.remove('mobile-edit');
};

function renderGraphSelect() {
  if (activeGraphId !== 'all' && !graphs.some(g => g.id === String(activeGraphId))) activeGraphId = 'all';
  graphSelect.innerHTML = '<option value="all">🌐 Все заметки</option>';
  graphs.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g.id;
    opt.textContent = `🕸 ${g.name}`;
    if (g.id === String(activeGraphId)) opt.selected = true;
    graphSelect.appendChild(opt);
  });
  deleteGraphBtn.style.display = activeGraphId === 'all' ? 'none' : 'inline-block';
}

graphSelect.addEventListener('change', () => {
  activeGraphId = graphSelect.value;
  deleteGraphBtn.style.display = activeGraphId === 'all' ? 'none' : 'inline-block';
  lastGraphSignature = buildGraphSignature();
  renderGraph();
});

function updateGraphFilterInputs() {
  const type = graphFilterType.value;
  graphFilterValue.innerHTML = '';
  if (type === 'branch') {
    graphFilterValue.style.display = 'block';
    graphCustomNotesEl.style.display = 'none';
    notes.forEach(n => {
      const opt = document.createElement('option');
      opt.value = n.id;
      opt.textContent = n.title.trim() || 'Без названия';
      graphFilterValue.appendChild(opt);
    });
  } else if (type === 'tag') {
    graphFilterValue.style.display = 'block';
    graphCustomNotesEl.style.display = 'none';
    [...new Set(notes.flatMap(n => n.tags || []))].sort().forEach(t => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = '#' + t;
      graphFilterValue.appendChild(opt);
    });
  } else {
    graphFilterValue.style.display = 'none';
    graphCustomNotesEl.style.display = 'flex';
    graphCustomNotesEl.innerHTML = '';
    notes.forEach(n => {
      const label = document.createElement('label');
      label.className = 'graph-note-check';
      label.innerHTML = `<input type="checkbox" value="${escapeHtml(n.id)}" /> <span>${escapeHtml(n.title.trim() || 'Без названия')}</span>`;
      graphCustomNotesEl.appendChild(label);
    });
  }
}

newGraphBtn.onclick = () => {
  graphNameInput.value = '';
  updateGraphFilterInputs();
  graphCreatorEl.style.display = 'flex';
  graphNameInput.focus();
};

graphFilterType.addEventListener('change', updateGraphFilterInputs);
document.getElementById('cancelGraphBtn').onclick = () => { graphCreatorEl.style.display = 'none'; };

document.getElementById('saveGraphBtn').onclick = async () => {
  const name = graphNameInput.value.trim();
  if (!name) { alert('Введи название графа'); return; }
  const filter_type = graphFilterType.value;
  let filter_value = '';
  let note_ids = [];

  if (filter_type === 'custom') {
    note_ids = [...graphCustomNotesEl.querySelectorAll('input:checked')].map(cb => String(cb.value));
    if (!note_ids.length) { alert('Выбери хотя бы одну заметку'); return; }
  } else {
    filter_value = graphFilterValue.value;
    if (!filter_value) { alert('Выбери ветку или тег'); return; }
  }

  const newGraph = {
    id: uid('g'),
    name,
    filter_type,
    filter_value,
    note_ids,
    created_at: new Date().toISOString()
  };

  if (tauriInvoke) {
    await tauriInvoke('save_graph', { graphId: newGraph.id, json: JSON.stringify(newGraph, null, 2) });
  }
  graphs.push(newGraph);
  activeGraphId = newGraph.id;
  graphCreatorEl.style.display = 'none';
  renderGraphSelect();
  lastGraphSignature = buildGraphSignature();
  renderGraph();
};

deleteGraphBtn.onclick = async () => {
  if (activeGraphId === 'all') return;
  if (!confirm('Удалить этот граф? (Сами заметки не удалятся)')) return;
  if (tauriInvoke) {
    await tauriInvoke('delete_graph', { graphId: String(activeGraphId) });
  }
  graphs = graphs.filter(g => g.id !== String(activeGraphId));
  activeGraphId = 'all';
  renderGraphSelect();
  lastGraphSignature = buildGraphSignature();
  renderGraph();
};

function isNoteMatchedByGraphFilter(graph, note) {
  if (graph.filter_type === 'tag') return (note.tags || []).includes(graph.filter_value);
  if (graph.filter_type === 'branch') return getDescendantIds(graph.filter_value).has(note.id);
  return false;
}

function renderNoteGraphsBar(note) {
  noteGraphsBarEl.innerHTML = '';
  if (!graphs.length) return;
  const label = document.createElement('span');
  label.className = 'note-graphs-label';
  label.textContent = 'Графы:';
  noteGraphsBarEl.appendChild(label);

  graphs.forEach(g => {
    const manualIds = (g.note_ids || []).map(String);
    const isManual = manualIds.includes(note.id);
    const isAuto = isNoteMatchedByGraphFilter(g, note);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.disabled = activeNoteReadOnly;
    chip.className = 'note-graph-chip' + (isManual ? ' active' : (isAuto ? ' auto' : ''));
    chip.textContent = `🕸 ${g.name}`;
    chip.title = isManual
      ? 'Убрать из графа'
      : (isAuto ? 'Входит автоматически по тегу/ветке (клик — закрепить вручную)' : 'Добавить в граф');
    chip.onclick = () => toggleNoteInGraph(g.id, note.id);
    noteGraphsBarEl.appendChild(chip);
  });
}

async function toggleNoteInGraph(graphId, noteId) {
  if (activeNoteReadOnly) return;
  const g = graphs.find(item => item.id === String(graphId));
  if (!g) return;
  const currentIds = (g.note_ids || []).map(String);
  g.note_ids = currentIds.includes(noteId)
    ? currentIds.filter(id => id !== noteId)
    : [...currentIds, noteId];

  if (tauriInvoke) {
    await tauriInvoke('save_graph', { graphId: g.id, json: JSON.stringify(g, null, 2) });
  }
  const current = notes.find(n => n.id === activeNoteId);
  if (current) renderNoteGraphsBar(current);
}

function getNotesForActiveGraph() {
  if (activeGraphId === 'all') return notes;
  const g = graphs.find(item => item.id === String(activeGraphId));
  if (!g) return notes;
  const manualSet = new Set((g.note_ids || []).map(String));
  return notes.filter(n => manualSet.has(n.id) || isNoteMatchedByGraphFilter(g, n));
}

function renderGraph() {
  if (typeof vis === 'undefined') {
    graphCanvasEl.innerHTML = '<div style="padding:20px;color:#ef4444;">Библиотека графа (vis-network) не найдена.</div>';
    return;
  }

  const visibleNotes = getNotesForActiveGraph();
  const visibleMap = new Map(visibleNotes.map(n => [n.id, n]));

  const nodesData = visibleNotes.map(n => ({
    id: n.id,
    label: (n.title.trim() || 'Без названия').slice(0, 28),
    color: {
      background: n.id === graphLinkSourceId ? '#f59e0b' : (n.id === activeNoteId ? '#3b82f6' : '#262626'),
      border: n.is_pinned ? '#f59e0b' : '#4b5563',
      highlight: { background: '#2563eb', border: '#93c5fd' }
    },
    font: { color: '#e4e4e4', size: 13 }
  }));

  const edgesData = [];

  visibleNotes.forEach(n => {
    if (n.parent_id && visibleMap.has(n.parent_id)) {
      edgesData.push({ id: `tree_${n.parent_id}_${n.id}`, from: n.parent_id, to: n.id, color: '#6b7280', width: 2 });
    }
  });

  noteLinks.forEach(l => {
    if (visibleMap.has(l.source_id) && visibleMap.has(l.target_id)) {
      edgesData.push({
        id: `link_${l.id}`,
        linkId: l.id,
        from: l.source_id,
        to: l.target_id,
        label: RELATION_LABELS[l.relation_type] || '',
        arrows: 'to',
        color: '#f59e0b',
        width: 2,
        font: { color: '#fbbf24', size: 10, strokeWidth: 0 }
      });
    }
  });

  visibleNotes.forEach(n => {
    extractWikiTargetsFromNote(n).forEach((target, idx) => {
      if (visibleMap.has(target.id)) {
        edgesData.push({ id: `wiki_${n.id}_${target.id}_${idx}`, from: n.id, to: target.id, arrows: 'to', dashes: true, color: '#3b82f6' });
      }
    });
  });

  const options = {
    nodes: { shape: 'box', margin: 8, borderWidth: 1.5 },
    physics: { stabilization: { iterations: 120 }, barnesHut: { gravitationalConstant: -2500 } },
    interaction: { hover: true }
  };

  requestAnimationFrame(() => {
    if (networkInstance) networkInstance.destroy();
    networkInstance = new vis.Network(graphCanvasEl, { nodes: nodesData, edges: edgesData }, options);

    networkInstance.on('click', async (params) => {
      if (params.nodes.length) {
        const clickedId = String(params.nodes[0]);
        if (isGraphLinkMode) {
          if (!graphLinkSourceId) {
            graphLinkSourceId = clickedId;
            updateGraphHint();
            lastGraphSignature = buildGraphSignature();
            renderGraph();
          } else if (graphLinkSourceId === clickedId) {
            graphLinkSourceId = null;
            updateGraphHint();
            lastGraphSignature = buildGraphSignature();
            renderGraph();
          } else {
            const src = graphLinkSourceId;
            graphLinkSourceId = null;
            updateGraphHint();
            await createNoteLink(src, clickedId, graphLinkTypeSelect.value);
          }
        } else {
          selectNote(clickedId);
        }
        return;
      }

      if (params.edges.length === 1) {
        const edgeId = String(params.edges[0]);
        if (edgeId.startsWith('link_')) {
          const linkId = edgeId.slice('link_'.length);
          const link = noteLinks.find(l => l.id === linkId);
          if (link) {
            const src = notes.find(n => n.id === link.source_id)?.title.trim() || 'Без названия';
            const tgt = notes.find(n => n.id === link.target_id)?.title.trim() || 'Без названия';
            if (confirm(`Удалить связь «${RELATION_LABELS[link.relation_type]}» между «${src}» и «${tgt}»?`)) {
              if (tauriInvoke) await tauriInvoke('delete_link', { linkId });
              noteLinks = noteLinks.filter(l => l.id !== linkId);
              lastGraphSignature = buildGraphSignature();
              renderGraph();
            }
          }
        }
      }
    });

    networkInstance.once('stabilizationIterationsDone', () => networkInstance.fit());
  });
}

// --- Lightbox для картинок ---
function openLightbox(url, title, relPath) {
  lightboxCurrentPath = relPath || null;
  lightboxImg.src = url;
  lightboxTitle.textContent = title || 'Изображение';
  lightboxOpenExternal.style.display = (relPath && tauriInvoke) ? 'inline-block' : 'none';
  lightboxModal.style.display = 'flex';
}

function closeLightbox() {
  lightboxModal.style.display = 'none';
  lightboxImg.src = '';
  lightboxCurrentPath = null;
}

lightboxOpenExternal.onclick = () => {
  if (lightboxCurrentPath) openAttachment({ path: lightboxCurrentPath });
};
document.getElementById('lightboxCloseBtn').onclick = closeLightbox;
lightboxModal.addEventListener('click', (e) => { if (e.target === lightboxModal) closeLightbox(); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (lightboxModal.style.display !== 'none') { closeLightbox(); return; }
    if (wikiPickerModal.style.display !== 'none') { closeWikiPicker(); return; }
    if (attDropdownMenuEl.classList.contains('open')) { closeAttachmentsMenu(); return; }
    if (mobileSettingsDrawerEl.classList.contains('open')) { closeMobileSettings(); return; }
    if (isArrowConnectMode) { setArrowConnectMode(false); return; }
    if (selectedObjId || selectedArrowId) {
      selectedObjId = null;
      selectedArrowId = null;
      updateArrowToolbar();
      renderCanvasObjects();
      renderCanvasArrows();
    }
  }
});

initApp();
