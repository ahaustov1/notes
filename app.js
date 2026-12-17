const SUPABASE_URL = 'https://vvlfstpwmdormjroiwhu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Xl_KFIYF5d3O5b2gDv4r3g_7pqOrU3X';
const BUCKET = 'note-files';

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
marked.setOptions({ breaks: true, gfm: true });

const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);

let notes = [];
let noteLinks = [];
let graphs = [];
let activeNoteId = null;
let selectedTags = new Set();
let activeGraphId = 'all';
let searchQuery = '';
let isGraphMode = false;
let isGraphLinkMode = false;
let graphLinkSourceId = null;
let collapsedIds = new Set();
let navStack = [];
let saveTimer = null;
let realtimeChannel = null;
let networkInstance = null;

// Состояние единого редактора и холста
const STANDARD_WIDTHS = [420, 1800, 3600];
let currentPageWidth = window.innerWidth <= 760 ? 420 : 1800;
let canvasObjects = [];
let canvasArrows = [];
let selectedObjId = null;
let selectedArrowId = null;
let isArrowConnectMode = false;
let arrowConnectStart = null; // { objId, anchor }
let isInteracting = false;
let lastSyncedContent = null;
let savedRange = null;
let lastEditableEl = null;
let wikiReplaceBrackets = false;

const ANCHORS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const signedUrlCache = new Map();

// Элементы DOM
const authScreenEl = document.getElementById('authScreen');
const loginForm = document.getElementById('loginForm');
const emailInput = document.getElementById('emailInput');
const passwordInput = document.getElementById('passwordInput');
const authErrorEl = document.getElementById('authError');
const userEmailEl = document.getElementById('userEmail');

const appEl = document.getElementById('app');
const searchInput = document.getElementById('searchInput');
const tagsDropdownEl = document.getElementById('tagsDropdown');
const tagsDropdownBtn = document.getElementById('tagsDropdownBtn');
const tagsDropdownLabel = document.getElementById('tagsDropdownLabel');
const tagsDropdownMenu = document.getElementById('tagsDropdownMenu');
const notesListEl = document.getElementById('notesList');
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

const breadcrumbsEl = document.getElementById('breadcrumbs');
const pageWidthPresetEl = document.getElementById('pageWidthPreset');
const pageWidthInputEl = document.getElementById('pageWidthInput');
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
const statusEl = document.getElementById('status');

const uploadProgressEl = document.getElementById('uploadProgress');
const uploadProgressNameEl = document.getElementById('uploadProgressName');
const uploadProgressPercentEl = document.getElementById('uploadProgressPercent');
const uploadProgressFillEl = document.getElementById('uploadProgressFill');

const linkTypeSelect = document.getElementById('linkTypeSelect');
const linkTargetSelect = document.getElementById('linkTargetSelect');
const linksListEl = document.getElementById('linksList');

// Модалки
const lightboxModal = document.getElementById('lightboxModal');
const lightboxImg = document.getElementById('lightboxImg');
const lightboxTitle = document.getElementById('lightboxTitle');
const lightboxDownload = document.getElementById('lightboxDownload');

const wikiPickerModal = document.getElementById('wikiPickerModal');
const wikiPickerSearch = document.getElementById('wikiPickerSearch');
const wikiPickerList = document.getElementById('wikiPickerList');

// --- Утилиты ---
function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getDefaultPageWidth() {
  return window.innerWidth <= 760 ? 420 : 1800;
}

function clampPageWidth(val) {
  const num = Math.round(Number(val) || getDefaultPageWidth());
  return Math.max(320, Math.min(3600, num));
}

function isImageFile(name) {
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name || '');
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
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

async function getSignedUrl(path) {
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now()) return cached.url;
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 3500 * 1000 });
  return data.signedUrl;
}

function navigateToNote(targetId) {
  if (activeNoteId && activeNoteId !== targetId) {
    navStack.push({ type: 'note', id: activeNoteId });
  }
  selectNote(targetId);
}

// --- Шторка свойств на мобильном и выпадающее меню файлов ---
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

// --- Двойное нажатие для открытия клавиатуры на сенсорных экранах ---
function placeCaretAtPoint(clientX, clientY, fallbackEl) {
  let range = null;
  if (document.caretRangeFromPoint) {
    range = document.caretRangeFromPoint(clientX, clientY);
  } else if (document.caretPositionFromPoint) {
    const pos = document.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
    }
  }
  const sel = window.getSelection();
  if (range && fallbackEl.contains(range.startContainer)) {
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    range = document.createRange();
    range.selectNodeContents(fallbackEl);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

function setupDoubleTapEdit(el) {
  if (!isTouchDevice) {
    el.contentEditable = 'true';
    return;
  }

  el.contentEditable = 'false';
  let downX = 0;
  let downY = 0;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  el.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
  });

  el.addEventListener('pointerup', (e) => {
    if (el.isContentEditable) return;
    if (e.target.closest('input[type="checkbox"], .wiki-link, a, button')) return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) {
      lastTapTime = 0;
      return;
    }

    const now = Date.now();
    if (now - lastTapTime < 420 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 40) {
      lastTapTime = 0;
      el.contentEditable = 'true';
      el.focus();
      placeCaretAtPoint(e.clientX, e.clientY, el);
    } else {
      lastTapTime = now;
      lastTapX = e.clientX;
      lastTapY = e.clientY;
    }
  });

  el.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== el) {
        el.contentEditable = 'false';
      }
    }, 120);
  });
}

setupDoubleTapEdit(noteEditorEl);

// --- Формат хранения заметки v2 ---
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
      name: alt || 'Изображение'
    });
    imgY += 190;
    return '';
  });

  md = md.replace(/\[\[([^\]]+)\]\]/g, (_, inner) => {
    const token = parseWikiToken(inner);
    const target = resolveWikiTarget(token);
    const display = escapeHtml(target ? (target.title.trim() || token.label) : token.label);
    const idAttr = target ? `data-wiki-id="${target.id}"` : (token.id ? `data-wiki-id="${token.id}"` : '');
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

function sanitizeRichHtml(html) {
  return DOMPurify.sanitize(html || '', {
    ADD_ATTR: ['data-wiki', 'data-wiki-id', 'contenteditable', 'checked', 'type', 'class']
  });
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
        addTarget(resolveWikiTarget({ id: id ? Number(id) : null, label }));
      });
    });
  } catch {}
  return [...targets.values()];
}

// --- Ширина листа для текущей заметки ---
function applyPageWidth(width, shouldClampObjects = false) {
  currentPageWidth = clampPageWidth(width);
  noteSheetEl.style.width = `${currentPageWidth}px`;
  pageWidthInputEl.value = currentPageWidth;
  pageWidthPresetEl.value = STANDARD_WIDTHS.includes(currentPageWidth) ? String(currentPageWidth) : 'custom';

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
  if (pageWidthPresetEl.value === 'custom') {
    pageWidthInputEl.focus();
    pageWidthInputEl.select();
    return;
  }
  applyPageWidth(Number(pageWidthPresetEl.value), true);
  scheduleSave();
});

pageWidthInputEl.addEventListener('change', () => {
  applyPageWidth(pageWidthInputEl.value, true);
  scheduleSave();
});

// --- Авторизация ---
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authErrorEl.textContent = '';
  const { error } = await db.auth.signInWithPassword({
    email: emailInput.value.trim(),
    password: passwordInput.value
  });
  if (error) authErrorEl.textContent = 'Неверный email или пароль';
});

document.getElementById('logoutBtn').onclick = async () => {
  await db.auth.signOut();
};

db.auth.onAuthStateChange((event, session) => {
  if (session) {
    authScreenEl.style.display = 'none';
    appEl.style.display = 'flex';
    userEmailEl.textContent = session.user.email;
    loadAllData();
    startRealtime();
  } else {
    authScreenEl.style.display = 'flex';
    appEl.style.display = 'none';
    notes = [];
    noteLinks = [];
    graphs = [];
    navStack = [];
    selectedTags.clear();
    activeGraphId = 'all';
    closeEditor();
    stopRealtime();
  }
});

// --- Realtime ---
function startRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = db.channel('kb-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => loadAllData())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'note_links' }, () => loadAllData())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'graphs' }, () => loadAllData())
    .subscribe();
}

function stopRealtime() {
  if (realtimeChannel) {
    db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

// --- Загрузка данных ---
async function loadAllData() {
  const [notesRes, linksRes, graphsRes] = await Promise.all([
    db.from('notes').select('*').order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }),
    db.from('note_links').select('*'),
    db.from('graphs').select('*').order('created_at', { ascending: true })
  ]);

  if (notesRes.error) {
    statusEl.textContent = 'Ошибка загрузки';
    console.error(notesRes.error);
    return;
  }

  notes = notesRes.data || [];
  noteLinks = linksRes.data || [];
  graphs = graphsRes.data || [];

  renderGraphSelect();
  renderTagsFilter();
  renderSidebarTree();

  if (isGraphMode) renderGraph();

  if (activeNoteId) {
    const current = notes.find(n => n.id === activeNoteId);
    if (!current) {
      closeEditor();
    } else {
      updatePinButton(current.is_pinned);
      renderBreadcrumbs(current);
      renderParentSelect(current);
      renderAttachmentsDropdown(current.attachments || []);
      renderLinksPanel(current);
      renderNoteGraphsBar(current);

      const activeEl = document.activeElement;
      const isUserBusy = isInteracting ||
        Boolean(saveTimer) ||
        Boolean(selectedObjId) ||
        Boolean(selectedArrowId) ||
        isArrowConnectMode ||
        [titleInput, tagsInput, arrowLabelInput, pageWidthInputEl].includes(activeEl) ||
        noteEditorEl.contains(activeEl) ||
        objectsLayerEl.contains(activeEl);

      if (!isUserBusy && current.content !== lastSyncedContent) {
        titleInput.value = current.title || '';
        tagsInput.value = (current.tags || []).join(', ');
        loadNoteIntoSheet(current);
      }
    }
  }
}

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
    navStack = [];
    createNote(note.id);
  };

  row.appendChild(toggleBtn);
  row.appendChild(main);
  row.appendChild(addChildBtn);
  row.onclick = () => {
    navStack = [];
    selectNote(note.id);
  };
  notesListEl.appendChild(row);
}

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim();
  renderSidebarTree();
});

// --- Хлебные крошки и смена родительской ветки ---
function getDescendantIds(noteId) {
  const result = new Set([noteId]);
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
      item.onclick = () => navigateToNote(n.id);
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
    opt.textContent = n.title.trim() || `Заметка #${n.id}`;
    if (n.id === note.parent_id) opt.selected = true;
    parentSelect.appendChild(opt);
  });
}

parentSelect.addEventListener('change', async () => {
  if (!activeNoteId) return;
  const newParentId = parentSelect.value ? Number(parentSelect.value) : null;
  statusEl.textContent = 'Перемещение...';
  const { error } = await db
    .from('notes')
    .update({ parent_id: newParentId, updated_at: new Date().toISOString() })
    .eq('id', activeNoteId);
  statusEl.textContent = error ? 'Ошибка' : 'Сохранено';
  loadAllData();
});

// --- Создание, выбор и удаление заметок ---
async function createNote(parentId = null, initialTitle = '') {
  const initialTags = selectedTags.size > 0 ? [...selectedTags] : [];
  const emptyV2 = JSON.stringify({ __kb_v: 2, pageWidth: getDefaultPageWidth(), html: '', objects: [], arrows: [] });
  const { data, error } = await db
    .from('notes')
    .insert([{ title: initialTitle, content: emptyV2, attachments: [], is_pinned: false, tags: initialTags, parent_id: parentId }])
    .select()
    .single();

  if (!error && data) {
    notes.unshift(data);
    setGraphMode(false);
    renderTagsFilter();
    selectNote(data.id);
    if (!isTouchDevice) titleInput.focus();
  }
}

function addChildNote() {
  if (!activeNoteId) return;
  closeMobileSettings();
  collapsedIds.delete(activeNoteId);
  navStack.push({ type: 'note', id: activeNoteId });
  createNote(activeNoteId);
}

document.getElementById('newNoteBtn').onclick = () => { navStack = []; createNote(null); };
document.getElementById('addChildBtn').onclick = addChildNote;
mobileAddChildBtn.onclick = addChildNote;

function loadNoteIntoSheet(note) {
  const data = parseNoteContent(note.content);
  lastSyncedContent = note.content || '';
  if (isTouchDevice) noteEditorEl.contentEditable = 'false';
  noteEditorEl.innerHTML = sanitizeRichHtml(data.html);
  canvasObjects = data.objects;
  canvasArrows = data.arrows;
  selectedObjId = null;
  selectedArrowId = null;
  setArrowConnectMode(false);
  updateArrowToolbar();
  applyPageWidth(data.pageWidth, false);
  renderCanvasObjects();
  renderCanvasArrows();
  updateSheetBounds();
}

function selectNote(id) {
  activeNoteId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;

  closeMobileSettings();
  closeAttachmentsMenu();
  setGraphMode(false);
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';
  titleInput.value = note.title || '';
  tagsInput.value = (note.tags || []).join(', ');
  updatePinButton(note.is_pinned);
  renderBreadcrumbs(note);
  renderParentSelect(note);
  renderAttachmentsDropdown(note.attachments || []);
  renderLinksPanel(note);
  renderNoteGraphsBar(note);
  loadNoteIntoSheet(note);
  statusEl.textContent = 'Сохранено';
  appEl.classList.add('mobile-edit');
  renderSidebarTree();
}

function closeEditor() {
  activeNoteId = null;
  lastSyncedContent = null;
  closeMobileSettings();
  closeAttachmentsMenu();
  emptyStateEl.style.display = isGraphMode ? 'none' : 'flex';
  editorFieldsEl.style.display = 'none';
  appEl.classList.remove('mobile-edit');
  renderSidebarTree();
}

async function deleteCurrentNote() {
  if (!activeNoteId) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!confirm(`Удалить заметку «${current?.title.trim() || 'Без названия'}»?`)) return;
  closeMobileSettings();
  const paths = (current?.attachments || []).map(a => a.path);
  if (paths.length) await db.storage.from(BUCKET).remove(paths);
  await db.from('notes').delete().eq('id', activeNoteId);
  navStack = [];
  closeEditor();
  loadAllData();
}

document.getElementById('deleteBtn').onclick = deleteCurrentNote;
mobileDeleteBtn.onclick = deleteCurrentNote;

document.getElementById('backBtn').onclick = () => {
  closeMobileSettings();
  closeAttachmentsMenu();
  navStack = [];
  appEl.classList.remove('mobile-edit');
};
document.getElementById('graphBackBtn').onclick = () => { navStack = []; setGraphMode(false); appEl.classList.remove('mobile-edit'); };

// --- Автосохранение ---
function parseTags(str) {
  return [...new Set(str.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean))];
}

function scheduleSave() {
  if (!activeNoteId) return;
  statusEl.textContent = 'Сохранение...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const parsedTags = parseTags(tagsInput.value);
    const serialized = serializeCurrentNoteContent();
    lastSyncedContent = serialized;
    const { error } = await db
      .from('notes')
      .update({
        title: titleInput.value,
        tags: parsedTags,
        content: serialized,
        updated_at: new Date().toISOString()
      })
      .eq('id', activeNoteId);
    statusEl.textContent = error ? 'Ошибка сохранения' : 'Сохранено';
  }, 450);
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
  if (!activeNoteId) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  const nextPinned = !current.is_pinned;
  updatePinButton(nextPinned);
  await db.from('notes').update({ is_pinned: nextPinned }).eq('id', activeNoteId);
  loadAllData();
}

pinBtn.onclick = togglePinCurrentNote;
mobilePinBtn.onclick = togglePinCurrentNote;

// --- Единый WYSIWYG-редактор ---
function saveCurrentSelection() {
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
  const target = lastEditableEl || noteEditorEl;
  if (!target.isContentEditable) target.contentEditable = 'true';
  target.focus();
  if (savedRange) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
}

document.addEventListener('selectionchange', saveCurrentSelection);

noteEditorEl.addEventListener('input', () => {
  scheduleSave();
  updateSheetBounds();
  checkWikiTriggerInEditable(noteEditorEl);
});

// Чекбоксы, Wiki-ссылки и снятие выделения по клику
noteSheetEl.addEventListener('click', (e) => {
  const cb = e.target.closest('input[type="checkbox"]');
  if (cb) {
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
    const target = resolveWikiTarget({ id: wikiId ? Number(wikiId) : null, label: wikiTitle });
    if (target) {
      navigateToNote(target.id);
    } else if (wikiTitle && confirm(`Заметка «${wikiTitle}» не найдена. Создать её?`)) {
      createNote(activeNoteId, wikiTitle);
    }
    return;
  }

  const link = e.target.closest('a');
  if (link && (e.ctrlKey || e.metaKey)) {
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

// --- Парсинг [[Wiki-ссылок]] и окно выбора заметки ---
function parseWikiToken(rawInner) {
  const idMatch = rawInner.match(/^(.*?)\|id:(\d+)$/);
  if (idMatch) return { label: idMatch[1].trim(), id: Number(idMatch[2]) };
  return { label: rawInner.trim(), id: null };
}

function resolveWikiTarget(token) {
  if (token.id) {
    const byId = notes.find(n => n.id === token.id);
    if (byId) return byId;
  }
  return notes.find(n => (n.title || '').trim().toLowerCase() === token.label.toLowerCase()) || null;
}

function checkWikiTriggerInEditable(editableEl) {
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
      const chipHtml = `<span class="wiki-link" contenteditable="false" data-wiki-id="${n.id}" data-wiki="${escapeHtml(title)}">${escapeHtml(title)}</span>&nbsp;`;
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
  if (!activeNoteId) return;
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
  if (!activeNoteId) return;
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
    ratioApplied: false
  });
  closeAttachmentsMenu();
}

function deleteCanvasObject(objId) {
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
  if (canvasObjects.length < 2) {
    alert('Добавь на лист хотя бы 2 объекта (картинку, текстовый блок или файл), чтобы соединить их стрелкой.');
    return;
  }
  setArrowConnectMode(!isArrowConnectMode);
};

function createCanvasArrow(fromId, fromAnchor, toId, toAnchor) {
  if (fromId === toId) return;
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
        const url = await getSignedUrl(obj.path);
        if (url) openLightbox(url, obj.name);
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

    el.appendChild(tb);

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
      getSignedUrl(obj.path).then(url => { if (url) img.src = url; });
      el.appendChild(img);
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
      attachMoveHandler(el, el, obj);
    } else if (obj.type === 'text') {
      const dragBar = document.createElement('div');
      dragBar.className = 'obj-drag-bar';
      dragBar.title = 'Сначала выдели блок, затем тяни за верхнюю полосу';
      const body = document.createElement('div');
      body.className = 'obj-text-body';
      body.dataset.objId = obj.id;
      body.innerHTML = sanitizeRichHtml(obj.html || '');
      setupDoubleTapEdit(body);

      body.addEventListener('pointerup', () => {
        if (selectedObjId !== obj.id) {
          selectObject(obj.id);
        }
      });
      body.addEventListener('input', () => {
        obj.html = getSerializedEditorHtml(body);
        scheduleSave();
        checkWikiTriggerInEditable(body);
      });
      el.appendChild(dragBar);
      el.appendChild(body);
      attachMoveHandler(dragBar, el, obj);
    }

    // 4 уголка изменения размера
    ['nw', 'ne', 'sw', 'se'].forEach(corner => {
      const rh = document.createElement('div');
      rh.className = `resize-handle rh-${corner}`;
      attachResizeHandler(rh, el, obj, corner);
      el.appendChild(rh);
    });

    // 8 точек привязки стрелок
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

    objectsLayerEl.appendChild(el);
  });
}

// Сначала выбор тапом/кликом (свайп прокручивает лист), перемещение — только после выделения
function attachMoveHandler(handleEl, objEl, obj) {
  handleEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.resize-handle') || e.target.closest('.anchor-dot') || e.target.closest('.obj-toolbar')) return;
    if (isArrowConnectMode) return;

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

// Изменение размера за уголки (для картинок — строго с сохранением соотношения сторон)
function attachResizeHandler(handleEl, objEl, obj, corner) {
  handleEl.addEventListener('pointerdown', (e) => {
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
    const isSel = arr.id === selectedArrowId;

    const hit = document.createElementNS(ns, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'arrow-hit');
    hit.addEventListener('pointerdown', (e) => {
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
  selectedArrowId = arrowId;
  selectedObjId = null;
  renderCanvasObjects();
  renderCanvasArrows();
  updateArrowToolbar();
}

function updateArrowToolbar() {
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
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
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
  if (!arr) return;
  arr.label = arrowLabelInput.value;
  renderCanvasArrows();
  scheduleSave();
});

arrowColorsEl.addEventListener('click', (e) => {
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
  const arr = canvasArrows.find(a => a.id === selectedArrowId);
  if (!arr) return;
  arr.cx = 0;
  arr.cy = 0;
  renderCanvasArrows();
  scheduleSave();
};

document.getElementById('arrowDeleteBtn').onclick = () => {
  if (!selectedArrowId) return;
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

// --- Компактный выпадающий список файлов ---
function renderAttachmentsDropdown(attachments) {
  attDropdownCountEl.textContent = attachments.length;
  mobileAttCountEl.textContent = attachments.length;
  attDropdownMenuEl.innerHTML = '';

  const uploadBtn = document.createElement('button');
  uploadBtn.type = 'button';
  uploadBtn.className = 'att-upload-btn';
  uploadBtn.textContent = '+ Загрузить файл или картинку';
  uploadBtn.onclick = () => {
    closeAttachmentsMenu();
    fileInput.click();
  };
  attDropdownMenuEl.appendChild(uploadBtn);

  if (!attachments.length) {
    const empty = document.createElement('div');
    empty.className = 'att-empty';
    empty.textContent = 'Файлов пока нет. Можно также перетащить файл или вставить скриншот (Ctrl+V).';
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
      getSignedUrl(att.path).then(url => { if (url) thumb.src = url; });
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

    const placeBtn = document.createElement('button');
    placeBtn.type = 'button';
    placeBtn.className = 'att-mini-btn';
    placeBtn.textContent = '+ На лист';
    placeBtn.title = 'Разместить на заметке';
    placeBtn.onclick = () => placeAttachmentOnSheet(att);

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'att-mini-btn';
    viewBtn.textContent = '👁';
    viewBtn.title = 'Открыть';
    viewBtn.onclick = async () => {
      closeAttachmentsMenu();
      if (isImageFile(att.name)) {
        const url = await getSignedUrl(att.path);
        if (url) openLightbox(url, att.name);
      } else {
        openAttachment(att);
      }
    };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'att-mini-btn del';
    delBtn.textContent = '×';
    delBtn.title = 'Удалить файл';
    delBtn.onclick = () => removeAttachment(att);

    btns.appendChild(placeBtn);
    btns.appendChild(viewBtn);
    btns.appendChild(delBtn);
    item.appendChild(btns);

    attDropdownMenuEl.appendChild(item);
  });
}

async function openAttachment(att) {
  statusEl.textContent = 'Открытие файла...';
  const url = await getSignedUrl(att.path);
  statusEl.textContent = 'Сохранено';
  if (!url) { alert('Не удалось открыть файл'); return; }
  window.open(url, '_blank');
}

async function removeAttachment(att) {
  if (!activeNoteId) return;
  statusEl.textContent = 'Удаление файла...';
  await db.storage.from(BUCKET).remove([att.path]);
  signedUrlCache.delete(att.path);
  const current = notes.find(n => n.id === activeNoteId);
  const updated = (current?.attachments || []).filter(a => a.path !== att.path);

  const removedObjIds = new Set(canvasObjects.filter(o => o.path === att.path).map(o => o.id));
  if (removedObjIds.size > 0) {
    canvasObjects = canvasObjects.filter(o => !removedObjIds.has(o.id));
    canvasArrows = canvasArrows.filter(a => !removedObjIds.has(a.fromId) && !removedObjIds.has(a.toId));
    renderCanvasObjects();
    renderCanvasArrows();
  }

  const serialized = serializeCurrentNoteContent();
  lastSyncedContent = serialized;
  await db.from('notes').update({
    attachments: updated,
    content: serialized,
    updated_at: new Date().toISOString()
  }).eq('id', activeNoteId);
  statusEl.textContent = 'Сохранено';
  loadAllData();
}

function uploadFileWithProgress(safePath, file, accessToken, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${safePath}`, true);
    xhr.setRequestHeader('apikey', SUPABASE_KEY);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? (onProgress(100), resolve()) : reject(new Error(xhr.responseText));
    xhr.onerror = () => reject(new Error('Ошибка сети'));
    xhr.send(file);
  });
}

async function uploadFiles(fileList, autoPlaceOnSheet = false) {
  if (!activeNoteId || !fileList.length) return;
  const { data: { session } } = await db.auth.getSession();
  if (!session) return;

  const current = notes.find(n => n.id === activeNoteId);
  const updated = [...(current?.attachments || [])];
  const files = Array.from(fileList);
  const newlyUploaded = [];

  uploadProgressEl.classList.add('visible');

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
    const safePath = `${activeNoteId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;

    uploadProgressNameEl.textContent = files.length > 1 ? `Загрузка (${i + 1}/${files.length}): ${file.name}` : `Загрузка: ${file.name}`;
    uploadProgressPercentEl.textContent = '0%';
    uploadProgressFillEl.style.width = '0%';

    try {
      await uploadFileWithProgress(safePath, file, session.access_token, (p) => {
        uploadProgressPercentEl.textContent = `${p}%`;
        uploadProgressFillEl.style.width = `${p}%`;
        statusEl.textContent = `Загрузка ${p}%...`;
      });
      const att = { name: file.name, path: safePath, size: file.size };
      updated.push(att);
      newlyUploaded.push(att);
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'Ошибка загрузки';
    }
  }

  uploadProgressEl.classList.remove('visible');

  if (autoPlaceOnSheet) {
    newlyUploaded.forEach(att => placeAttachmentOnSheet(att));
  }

  const serialized = serializeCurrentNoteContent();
  lastSyncedContent = serialized;
  await db.from('notes').update({
    attachments: updated,
    content: serialized,
    updated_at: new Date().toISOString()
  }).eq('id', activeNoteId);
  statusEl.textContent = 'Сохранено';
  loadAllData();
}

fileInput.addEventListener('change', () => {
  uploadFiles(fileInput.files, false);
  fileInput.value = '';
});

// Drag & Drop на область редактора
let dragCounter = 0;
editorFieldsEl.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragCounter++;
  editorFieldsEl.classList.add('drag-over');
});
editorFieldsEl.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
});
editorFieldsEl.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) { dragCounter = 0; editorFieldsEl.classList.remove('drag-over'); }
});
editorFieldsEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  editorFieldsEl.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files, true);
});

// Вставка скриншотов через Ctrl + V (сразу помещает на лист)
document.addEventListener('paste', (e) => {
  if (!activeNoteId || isGraphMode) return;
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
    opt.textContent = `${n.title.trim() || `Заметка #${n.id}`} (${getNotePathString(n)})`;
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
  targetSpan.onclick = () => navigateToNote(targetNote.id);

  chip.appendChild(typeSpan);
  chip.appendChild(targetSpan);

  if (linkId) {
    const delBtn = document.createElement('button');
    delBtn.className = 'link-chip-del';
    delBtn.textContent = '×';
    delBtn.title = 'Удалить связь';
    delBtn.onclick = async () => {
      await db.from('note_links').delete().eq('id', linkId);
      loadAllData();
    };
    chip.appendChild(delBtn);
  }

  linksListEl.appendChild(chip);
}

async function createNoteLink(sourceId, targetId, relationType) {
  if (sourceId === targetId) return;
  const exists = noteLinks.some(l => l.source_id === sourceId && l.target_id === targetId && l.relation_type === relationType);
  if (exists) return;
  await db.from('note_links').insert([{ source_id: sourceId, target_id: targetId, relation_type: relationType }]);
  loadAllData();
}

document.getElementById('addLinkBtn').onclick = async () => {
  if (!activeNoteId || !linkTargetSelect.value) return;
  await createNoteLink(activeNoteId, Number(linkTargetSelect.value), linkTypeSelect.value);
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

function setGraphMode(enabled) {
  isGraphMode = enabled;
  graphToggleBtn.className = 'btn ' + (enabled ? 'btn-active' : 'btn-secondary');
  if (!enabled) setGraphLinkMode(false);

  if (enabled) {
    closeMobileSettings();
    closeAttachmentsMenu();
    graphViewEl.style.display = 'flex';
    editorFieldsEl.style.display = 'none';
    emptyStateEl.style.display = 'none';
    appEl.classList.add('mobile-edit');
    renderGraph();
  } else {
    graphViewEl.style.display = 'none';
    graphCreatorEl.style.display = 'none';
    if (activeNoteId) editorFieldsEl.style.display = 'flex';
    else emptyStateEl.style.display = 'flex';
  }
}

graphToggleBtn.onclick = () => setGraphMode(!isGraphMode);
document.getElementById('closeGraphBtn').onclick = () => {
  setGraphMode(false);
  if (window.innerWidth <= 760) appEl.classList.remove('mobile-edit');
};

function renderGraphSelect() {
  if (activeGraphId !== 'all' && !graphs.some(g => String(g.id) === String(activeGraphId))) activeGraphId = 'all';
  graphSelect.innerHTML = '<option value="all">🌐 Все заметки</option>';
  graphs.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g.id;
    opt.textContent = `🕸 ${g.name}`;
    if (String(g.id) === String(activeGraphId)) opt.selected = true;
    graphSelect.appendChild(opt);
  });
  deleteGraphBtn.style.display = activeGraphId === 'all' ? 'none' : 'inline-block';
}

graphSelect.addEventListener('change', () => {
  activeGraphId = graphSelect.value;
  deleteGraphBtn.style.display = activeGraphId === 'all' ? 'none' : 'inline-block';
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
      opt.textContent = n.title.trim() || `Заметка #${n.id}`;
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
      label.innerHTML = `<input type="checkbox" value="${n.id}" /> <span>${escapeHtml(n.title.trim() || 'Без названия')}</span>`;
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
    note_ids = [...graphCustomNotesEl.querySelectorAll('input:checked')].map(cb => Number(cb.value));
    if (!note_ids.length) { alert('Выбери хотя бы одну заметку'); return; }
  } else {
    filter_value = graphFilterValue.value;
    if (!filter_value) { alert('Выбери ветку или тег'); return; }
  }

  const { data, error } = await db.from('graphs').insert([{ name, filter_type, filter_value, note_ids }]).select().single();
  if (!error && data) {
    activeGraphId = String(data.id);
    graphCreatorEl.style.display = 'none';
    loadAllData();
  }
};

deleteGraphBtn.onclick = async () => {
  if (activeGraphId === 'all') return;
  if (!confirm('Удалить этот граф? (Сами заметки не удалятся)')) return;
  await db.from('graphs').delete().eq('id', Number(activeGraphId));
  activeGraphId = 'all';
  loadAllData();
};

function isNoteMatchedByGraphFilter(graph, note) {
  if (graph.filter_type === 'tag') return (note.tags || []).includes(graph.filter_value);
  if (graph.filter_type === 'branch') return getDescendantIds(Number(graph.filter_value)).has(note.id);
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
    const manualIds = (g.note_ids || []).map(Number);
    const isManual = manualIds.includes(note.id);
    const isAuto = isNoteMatchedByGraphFilter(g, note);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'note-graph-chip' + (isManual ? ' active' : (isAuto ? ' auto' : ''));
    chip.textContent = `🕸 ${g.name}`;
    chip.onclick = () => toggleNoteInGraph(g.id, note.id);
    noteGraphsBarEl.appendChild(chip);
  });
}

async function toggleNoteInGraph(graphId, noteId) {
  const g = graphs.find(item => item.id === graphId);
  if (!g) return;
  const currentIds = (g.note_ids || []).map(Number);
  const nextIds = currentIds.includes(noteId) ? currentIds.filter(id => id !== noteId) : [...currentIds, noteId];
  statusEl.textContent = 'Сохранение...';
  const { error } = await db.from('graphs').update({ note_ids: nextIds }).eq('id', graphId);
  statusEl.textContent = error ? 'Ошибка' : 'Сохранено';
  if (!error) loadAllData();
}

function getNotesForActiveGraph() {
  if (activeGraphId === 'all') return notes;
  const g = graphs.find(item => String(item.id) === String(activeGraphId));
  if (!g) return notes;
  const manualSet = new Set((g.note_ids || []).map(Number));
  return notes.filter(n => manualSet.has(n.id) || isNoteMatchedByGraphFilter(g, n));
}

function renderGraph() {
  if (typeof vis === 'undefined') {
    graphCanvasEl.innerHTML = '<div style="padding:20px;color:#ef4444;">Библиотека графа (vis-network) не загрузилась.</div>';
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
        const clickedId = params.nodes[0];
        if (isGraphLinkMode) {
          if (!graphLinkSourceId) {
            graphLinkSourceId = clickedId;
            updateGraphHint();
            renderGraph();
          } else if (graphLinkSourceId === clickedId) {
            graphLinkSourceId = null;
            updateGraphHint();
            renderGraph();
          } else {
            const src = graphLinkSourceId;
            graphLinkSourceId = null;
            updateGraphHint();
            await createNoteLink(src, clickedId, graphLinkTypeSelect.value);
          }
        } else {
          navStack.push({ type: 'graph' });
          selectNote(clickedId);
        }
        return;
      }

      if (params.edges.length === 1) {
        const edgeId = params.edges[0];
        if (String(edgeId).startsWith('link_')) {
          const linkId = Number(String(edgeId).replace('link_', ''));
          const link = noteLinks.find(l => l.id === linkId);
          if (link) {
            const src = notes.find(n => n.id === link.source_id)?.title.trim() || 'Без названия';
            const tgt = notes.find(n => n.id === link.target_id)?.title.trim() || 'Без названия';
            if (confirm(`Удалить связь «${RELATION_LABELS[link.relation_type]}» между «${src}» и «${tgt}»?`)) {
              await db.from('note_links').delete().eq('id', linkId);
              loadAllData();
            }
          }
        }
      }
    });

    networkInstance.once('stabilizationIterationsDone', () => networkInstance.fit());
  });
}

// --- Lightbox для картинок ---
function openLightbox(url, title) {
  lightboxImg.src = url;
  lightboxTitle.textContent = title || 'Изображение';
  lightboxDownload.href = url;
  lightboxModal.style.display = 'flex';
}

function closeLightbox() {
  lightboxModal.style.display = 'none';
  lightboxImg.src = '';
}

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

// --- Системный жест/кнопка «Назад» в Android (Capacitor) ---
function handleSystemBack() {
  if (lightboxModal.style.display !== 'none') { closeLightbox(); return true; }
  if (wikiPickerModal.style.display !== 'none') { closeWikiPicker(); return true; }
  if (attDropdownMenuEl.classList.contains('open')) { closeAttachmentsMenu(); return true; }
  if (mobileSettingsDrawerEl.classList.contains('open')) { closeMobileSettings(); return true; }
  if (tagsDropdownEl.classList.contains('open')) { tagsDropdownEl.classList.remove('open'); return true; }
  if (graphCreatorEl.style.display !== 'none') { graphCreatorEl.style.display = 'none'; return true; }
  if (isArrowConnectMode) { setArrowConnectMode(false); return true; }
  if (selectedObjId || selectedArrowId) {
    selectedObjId = null;
    selectedArrowId = null;
    updateArrowToolbar();
    renderCanvasObjects();
    renderCanvasArrows();
    return true;
  }

  if (isGraphMode) {
    if (isGraphLinkMode) { setGraphLinkMode(false); return true; }
    setGraphMode(false);
    appEl.classList.remove('mobile-edit');
    return true;
  }

  if (navStack.length > 0) {
    const prev = navStack.pop();
    if (prev.type === 'graph') { setGraphMode(true); return true; }
    if (prev.type === 'note' && notes.some(n => n.id === prev.id)) { selectNote(prev.id); return true; }
  }

  if (window.innerWidth <= 760 && appEl.classList.contains('mobile-edit')) {
    appEl.classList.remove('mobile-edit');
    return true;
  }

  return false;
}

if (window.Capacitor?.Plugins?.App) {
  const CapApp = window.Capacitor.Plugins.App;
  CapApp.addListener('backButton', () => {
    const handled = handleSystemBack();
    if (!handled) {
      if (typeof CapApp.minimizeApp === 'function') CapApp.minimizeApp();
      else CapApp.exitApp();
    }
  });
}

if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js');
}
