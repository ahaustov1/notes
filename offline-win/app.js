marked.setOptions({ breaks: true, gfm: true });

const tauriInvoke = window.__TAURI__?.core?.invoke || null;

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

let selectedTags = new Set();
let activeGraphId = 'all';
let searchQuery = '';
let isPreviewMode = false;
let isGraphMode = false;
let isGraphLinkMode = false;
let graphLinkSourceId = null;
let collapsedIds = new Set();
let saveTimer = null;
let networkInstance = null;
let lastGraphSignature = '';
let wikiReplaceOpenBrackets = false;
let lightboxCurrentPath = null;
let isSyncing = false;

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
const parentSelect = document.getElementById('parentSelect');
const titleInput = document.getElementById('noteTitle');
const tagsInput = document.getElementById('noteTags');
const noteGraphsBarEl = document.getElementById('noteGraphsBar');
const contentInput = document.getElementById('noteContent');
const formatBarEl = document.getElementById('formatBar');
const previewEl = document.getElementById('markdownPreview');
const modeToggleBtn = document.getElementById('modeToggleBtn');
const imagesGalleryEl = document.getElementById('imagesGallery');
const attachmentsBarEl = document.getElementById('attachmentsBar');
const fileInput = document.getElementById('fileInput');
const pinBtn = document.getElementById('pinBtn');
const attachBtn = document.getElementById('attachBtn');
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
function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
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

async function getAttachmentDataUrl(att) {
  if (imageUrlCache.has(att.path)) return imageUrlCache.get(att.path);
  if (!tauriInvoke) return null;
  try {
    const base64 = await tauriInvoke('read_file_base64', { relPath: att.path });
    const url = `data:${guessMime(att.name, att.mime)};base64,${base64}`;
    imageUrlCache.set(att.path, url);
    return url;
  } catch (err) {
    console.error('Ошибка чтения изображения:', err);
    return null;
  }
}

// --- Блокировки и синхронизация по файлам ---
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
  contentInput.readOnly = ro;
  parentSelect.disabled = ro;
  pinBtn.disabled = ro;
  attachBtn.disabled = ro;
  deleteBtn.disabled = ro;
  linkTypeSelect.disabled = ro;
  linkTargetSelect.disabled = ro;
  addLinkBtn.disabled = ro;

  if (ro) {
    modeToggleBtn.style.display = 'none';
    formatBarEl.style.display = 'none';
    lockBannerEl.style.display = 'flex';
    if (activeNoteFreed) {
      lockBannerEl.className = 'lock-banner freed';
      lockBannerTextEl.textContent = '🔓 Заметка освободилась — можно перейти к редактированию';
      lockActionBtn.textContent = '✏️ Редактировать';
      lockActionBtn.className = 'btn btn-sm';
    } else {
      lockBannerEl.className = 'lock-banner';
      lockBannerTextEl.textContent = `🔒 Редактирует: ${activeNoteLockOwner} — только чтение (текст обновляется автоматически)`;
      lockActionBtn.textContent = '🔄 Проверить';
      lockActionBtn.className = 'btn btn-secondary btn-sm';
    }
    statusEl.textContent = 'Только чтение';
  } else {
    modeToggleBtn.style.display = '';
    lockBannerEl.style.display = 'none';
    formatBarEl.style.display = isPreviewMode ? 'none' : 'flex';
  }
}

lockActionBtn.onclick = async () => {
  if (!activeNoteId) return;
  await selectNote(activeNoteId, true);
};

async function initApp() {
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
        setPreviewMode(true);
        applyLockUI();
        statusEl.textContent = 'Блокировка потеряна — чтение';
        await syncFromDisk(false);
      }
    } catch (err) {
      console.error('Ошибка heartbeat:', err);
    }
  }, 15000);

  window.addEventListener('focus', () => syncFromDisk(false));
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

    // Если прямо сейчас правим свою заметку с несохранёнными правками, не теряем локальный текст
    if (activeNoteId && !activeNoteReadOnly && hasUnsavedChanges) {
      const localActive = notes.find(n => n.id === activeNoteId);
      const diskIdx = normNotes.findIndex(n => n.id === activeNoteId);
      if (localActive && diskIdx >= 0) {
        normNotes[diskIdx] = {
          ...normNotes[diskIdx],
          title: titleInput.value,
          tags: parseTags(tagsInput.value),
          content: contentInput.value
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
          // Проверяем, не забрал ли кто-то заметку после обрыва сети
          if (lk && lk.client_id !== clientInfo.client_id) {
            activeNoteReadOnly = true;
            activeNoteLockOwner = lk.user;
            activeNoteFreed = false;
            clearTimeout(saveTimer);
            hasUnsavedChanges = false;
            setPreviewMode(true);
            applyLockUI();
            renderNoteIntoEditor(current, true);
          } else {
            renderBreadcrumbs(current);
            renderParentSelect(current);
            renderLinksPanel(current);
            renderNoteGraphsBar(current);
          }
        } else {
          // В режиме только чтение: отслеживаем статус замка и подтягиваем свежий текст коллеги
          if (lk && lk.client_id !== clientInfo.client_id) {
            activeNoteLockOwner = lk.user;
            activeNoteFreed = false;
          } else {
            activeNoteFreed = true;
          }
          applyLockUI();

          const stamp = `${current.id}:${current.updated_at}:${(current.attachments || []).length}:${noteLinks.length}`;
          if (forceRender || stamp !== lastReadOnlyStamp) {
            lastReadOnlyStamp = stamp;
            renderNoteIntoEditor(current, true);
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

// --- Выпадающий фильтр тегов с галочками ---
tagsDropdownBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  tagsDropdownEl.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!tagsDropdownEl.contains(e.target)) tagsDropdownEl.classList.remove('open');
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

// --- Дерево заметок в сайдбаре ---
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
        (note.content || '').toLowerCase().includes(q) ||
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
async function createNote(parentId = null, initialTitle = '') {
  await flushPendingSave();
  await releaseCurrentLock();

  const now = new Date().toISOString();
  const newNote = {
    id: makeId('n'),
    title: initialTitle,
    content: '',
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

  isGraphMode = false;
  graphToggleBtn.className = 'btn btn-secondary';
  graphViewEl.style.display = 'none';
  graphCreatorEl.style.display = 'none';
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';

  setPreviewMode(false);
  applyLockUI();
  renderNoteIntoEditor(newNote, true);
  renderTagsFilter();
  renderSidebarTree();
  statusEl.textContent = 'Сохранено';
  appEl.classList.add('mobile-edit');
  titleInput.focus();
}

document.getElementById('newNoteBtn').onclick = () => createNote(null);
document.getElementById('addChildBtn').onclick = () => {
  if (activeNoteId) {
    collapsedIds.delete(activeNoteId);
    createNote(activeNoteId);
  }
};

function renderNoteIntoEditor(note, updateInputs) {
  if (updateInputs) {
    titleInput.value = note.title || '';
    tagsInput.value = (note.tags || []).join(', ');
    contentInput.value = note.content || '';
  }
  updatePinButton(note.is_pinned);
  renderBreadcrumbs(note);
  renderParentSelect(note);
  renderAttachments(note.attachments || []);
  renderLinksPanel(note);
  renderNoteGraphsBar(note);
  if (isPreviewMode || activeNoteReadOnly) renderPreview();
}

async function selectNote(id, forceReacquire = false) {
  const targetId = String(id);
  const mySeq = ++selectSeq;

  if (activeNoteId && (activeNoteId !== targetId || forceReacquire)) {
    await flushPendingSave();
    if (activeNoteId !== targetId) {
      await releaseCurrentLock();
    }
  }

  // Сначала обновим свежую версию с диска, чтобы увидеть последние правки коллег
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
  lastReadOnlyStamp = `${note.id}:${note.updated_at}:${(note.attachments || []).length}:${noteLinks.length}`;

  isGraphMode = false;
  graphToggleBtn.className = 'btn btn-secondary';
  setGraphLinkMode(false);
  graphViewEl.style.display = 'none';
  graphCreatorEl.style.display = 'none';
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';

  if (activeNoteReadOnly) {
    setPreviewMode(true);
  } else if (forceReacquire) {
    setPreviewMode(false);
  }

  applyLockUI();
  renderNoteIntoEditor(note, true);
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
  emptyStateEl.style.display = isGraphMode ? 'none' : 'flex';
  editorFieldsEl.style.display = 'none';
  appEl.classList.remove('mobile-edit');
  renderSidebarTree();
}

deleteBtn.onclick = async () => {
  if (!activeNoteId || activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  if (!confirm(`Удалить заметку «${current.title.trim() || 'Без названия'}»?`)) return;

  clearTimeout(saveTimer);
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

    // Удаляем связанные файлы связей
    const linksToDelete = noteLinks.filter(l => l.source_id === delId || l.target_id === delId);
    for (const l of linksToDelete) {
      try { await tauriInvoke('delete_link', { linkId: l.id }); } catch {}
    }

    // Убираем заметку из списков графов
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
};

document.getElementById('backBtn').onclick = () => appEl.classList.remove('mobile-edit');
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
  current.content = contentInput.value;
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
  await saveActiveNoteNow();
}

function scheduleSave() {
  if (!activeNoteId || activeNoteReadOnly) return;
  hasUnsavedChanges = true;
  statusEl.textContent = 'Сохранение...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveActiveNoteNow();
  }, 400);
}

titleInput.addEventListener('input', scheduleSave);
tagsInput.addEventListener('input', scheduleSave);
contentInput.addEventListener('input', () => {
  if (activeNoteReadOnly) return;
  scheduleSave();
  const pos = contentInput.selectionStart;
  if (pos >= 2 && contentInput.value.slice(pos - 2, pos) === '[[') {
    openWikiPicker(true);
  }
});

// --- Закрепление ---
function updatePinButton(isPinned) {
  pinBtn.className = 'btn ' + (isPinned ? 'btn-pinned' : 'btn-secondary');
  pinBtn.title = isPinned ? 'Открепить' : 'Закрепить заметку';
}

pinBtn.onclick = async () => {
  if (activeNoteReadOnly) return;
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
};

// --- Парсинг [[Wiki-ссылок]] (поддержка старых числовых и новых строковых ID) ---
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

// --- Окно выбора заметки для [[Wiki-ссылки]] ---
function openWikiPicker(replaceBrackets = false) {
  if (activeNoteReadOnly) return;
  wikiReplaceOpenBrackets = replaceBrackets;
  wikiPickerSearch.value = '';
  renderWikiPickerList();
  wikiPickerModal.style.display = 'flex';
  wikiPickerSearch.focus();
}

function closeWikiPicker() {
  wikiPickerModal.style.display = 'none';
  if (!activeNoteReadOnly) contentInput.focus();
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
      const start = contentInput.selectionStart;
      const end = contentInput.selectionEnd;
      const insertStart = (wikiReplaceOpenBrackets && start >= 2 && contentInput.value.slice(start - 2, start) === '[[')
        ? start - 2
        : start;
      const safeTitle = title.replace(/[\[\]|]/g, '');
      contentInput.setRangeText(`[[${safeTitle}|id:${n.id}]]`, insertStart, end, 'end');
      closeWikiPicker();
      scheduleSave();
    };
    wikiPickerList.appendChild(item);
  });
}

wikiPickerSearch.addEventListener('input', renderWikiPickerList);
document.getElementById('wikiPickerCloseBtn').onclick = closeWikiPicker;
wikiPickerModal.addEventListener('click', (e) => { if (e.target === wikiPickerModal) closeWikiPicker(); });

// --- Markdown, чеклисты, картинки в тексте и [[Wiki-ссылки]] ---
function setPreviewMode(enabled) {
  isPreviewMode = enabled;
  if (isPreviewMode) {
    contentInput.style.display = 'none';
    formatBarEl.style.display = 'none';
    previewEl.style.display = 'block';
    modeToggleBtn.textContent = '✏️ Редактор';
    modeToggleBtn.className = 'btn btn-active';
    renderPreview();
  } else {
    contentInput.style.display = 'block';
    formatBarEl.style.display = activeNoteReadOnly ? 'none' : 'flex';
    previewEl.style.display = 'none';
    modeToggleBtn.textContent = '👁 Просмотр';
    modeToggleBtn.className = 'btn btn-secondary';
  }
}

modeToggleBtn.onclick = () => {
  if (activeNoteReadOnly) return;
  setPreviewMode(!isPreviewMode);
};

async function renderPreview() {
  let md = contentInput.value || '*Пустая заметка*';

  md = md.replace(/!\[([^\]]*)\]\(attachment:([^)]+)\)/g, (_, alt, path) => {
    const safeAlt = alt.replace(/"/g, '&quot;');
    const safePath = path.trim().replace(/"/g, '&quot;');
    return `<img alt="${safeAlt}" data-att-path="${safePath}" src="" />`;
  });

  md = md.replace(/\[\[([^\]]+)\]\]/g, (_, inner) => {
    const token = parseWikiToken(inner);
    const target = resolveWikiTarget(token);
    const cls = target ? 'wiki-link' : 'wiki-link missing';
    const display = escapeHtml(target ? (target.title.trim() || token.label) : token.label);
    const idAttr = target ? `data-wiki-id="${escapeHtml(target.id)}"` : (token.id ? `data-wiki-id="${escapeHtml(token.id)}"` : '');
    return `<a href="#" class="${cls}" ${idAttr} data-wiki="${escapeHtml(token.label)}">${display}</a>`;
  });

  previewEl.innerHTML = DOMPurify.sanitize(marked.parse(md), {
    ADD_ATTR: ['data-wiki', 'data-wiki-id', 'data-att-path']
  });

  const current = notes.find(n => n.id === activeNoteId);
  previewEl.querySelectorAll('img[data-att-path]').forEach(async (img) => {
    const path = img.getAttribute('data-att-path');
    const att = (current?.attachments || []).find(a => a.path === path) || { path, name: img.alt || path };
    const url = await getAttachmentDataUrl(att);
    if (url) {
      img.src = url;
      img.onclick = () => openLightbox(url, att.name || 'Изображение', path);
    }
  });

  previewEl.querySelectorAll('input[type="checkbox"]').forEach((cb, index) => {
    if (activeNoteReadOnly) {
      cb.setAttribute('disabled', 'disabled');
    } else {
      cb.removeAttribute('disabled');
      cb.addEventListener('change', () => toggleCheckboxInMarkdown(index, cb.checked));
    }
  });

  previewEl.querySelectorAll('a').forEach(a => {
    const wikiId = a.getAttribute('data-wiki-id');
    const wikiTitle = a.getAttribute('data-wiki');
    if (wikiId || wikiTitle) {
      a.onclick = (e) => {
        e.preventDefault();
        const target = resolveWikiTarget({ id: wikiId || null, label: wikiTitle || '' });
        if (target) {
          selectNote(target.id);
        } else if (wikiTitle && confirm(`Заметка «${wikiTitle}» не найдена. Создать её?`)) {
          createNote(activeNoteId, wikiTitle);
        }
      };
    } else {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  });
}

function toggleCheckboxInMarkdown(targetIndex, isChecked) {
  if (activeNoteReadOnly) return;
  let currentIndex = 0;
  contentInput.value = contentInput.value.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (match, p1, p2, p3) => {
    if (currentIndex++ === targetIndex) return `${p1}${isChecked ? 'x' : ' '}${p3}`;
    return match;
  });
  scheduleSave();
}

formatBarEl.addEventListener('click', (e) => {
  if (activeNoteReadOnly) return;
  const btn = e.target.closest('.fmt-btn');
  if (!btn) return;
  const type = btn.dataset.fmt;

  if (type === 'wikilink') {
    openWikiPicker(false);
    return;
  }

  const start = contentInput.selectionStart;
  const end = contentInput.selectionEnd;
  const text = contentInput.value;
  const selected = text.slice(start, end);

  let replacement = '';
  if (type === 'bold') replacement = `**${selected || 'текст'}**`;
  else if (type === 'italic') replacement = `*${selected || 'текст'}*`;
  else if (type === 'heading') replacement = `\n## ${selected || 'Заголовок'}\n`;
  else if (type === 'checklist') replacement = `${start > 0 && text[start - 1] !== '\n' ? '\n' : ''}- [ ] ${selected}`;
  else if (type === 'list') replacement = `${start > 0 && text[start - 1] !== '\n' ? '\n' : ''}- ${selected}`;
  else if (type === 'code') replacement = `\n\`\`\`\n${selected || 'код'}\n\`\`\`\n`;

  contentInput.setRangeText(replacement, start, end, 'end');
  contentInput.focus();
  scheduleSave();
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
    if (!target) return;
    appendLinkChip(RELATION_LABELS[l.relation_type] || l.relation_type, target, l.id);
  });

  noteLinks.filter(l => l.target_id === note.id).forEach(l => {
    const source = notes.find(n => n.id === l.source_id);
    if (!source) return;
    const revLabel = l.relation_type === 'depends_on' ? 'Нужна для' : (l.relation_type === 'blocks' ? 'Заблокирована' : 'Связано с');
    appendLinkChip(`← ${revLabel}`, source, l.id);
  });

  notes.forEach(other => {
    if (other.id === note.id) return;
    const matches = [...(other.content || '').matchAll(/\[\[([^\]]+)\]\]/g)];
    const mentionsCurrent = matches.some(m => {
      const target = resolveWikiTarget(parseWikiToken(m[1]));
      return target && target.id === note.id;
    });
    if (mentionsCurrent) appendLinkChip('← Упоминается в', other, null);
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
    id: makeId('l'),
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

// --- Несколько графов, создание и удаление связей на графе ---
function setGraphLinkMode(enabled) {
  isGraphLinkMode = enabled;
  graphLinkSourceId = null;
  graphLinkModeBtn.className = 'btn btn-sm ' + (enabled ? 'btn-active' : 'btn-secondary');
  updateGraphHint();
}

function updateGraphHint() {
  if (!isGraphLinkMode) {
    graphHintEl.style.display = 'none';
    return;
  }
  graphHintEl.style.display = 'block';
  if (!graphLinkSourceId) {
    graphHintEl.textContent = `Режим связывания (${RELATION_LABELS[graphLinkTypeSelect.value]}): кликни по ПЕРВОЙ заметке (откуда идёт связь). Клик по оранжевой стрелке удаляет связь.`;
  } else {
    const src = notes.find(n => n.id === graphLinkSourceId);
    graphHintEl.textContent = `Выбрана «${src?.title.trim() || 'Без названия'}» → кликни по ВТОРОЙ заметке для создания связи «${RELATION_LABELS[graphLinkTypeSelect.value]}».`;
  }
}

graphLinkModeBtn.onclick = () => setGraphLinkMode(!isGraphLinkMode);
graphLinkTypeSelect.addEventListener('change', updateGraphHint);

async function setGraphMode(enabled) {
  if (enabled) {
    await flushPendingSave();
    await releaseCurrentLock();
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
      await selectNote(activeNoteId);
    } else {
      emptyStateEl.style.display = 'flex';
    }
  }
}

graphToggleBtn.onclick = () => setGraphMode(!isGraphMode);
document.getElementById('closeGraphBtn').onclick = () => setGraphMode(false);

function renderGraphSelect() {
  if (activeGraphId !== 'all' && !graphs.some(g => g.id === String(activeGraphId))) {
    activeGraphId = 'all';
  }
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
    const allTags = [...new Set(notes.flatMap(n => n.tags || []))].sort();
    allTags.forEach(t => {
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
    id: makeId('g'),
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
    const matches = [...(n.content || '').matchAll(/\[\[([^\]]+)\]\]/g)];
    matches.forEach((m, idx) => {
      const target = resolveWikiTarget(parseWikiToken(m[1]));
      if (target && visibleMap.has(target.id) && target.id !== n.id) {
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
    if (lightboxModal.style.display !== 'none') closeLightbox();
    if (wikiPickerModal.style.display !== 'none') closeWikiPicker();
  }
});

// --- Локальные файлы, миниатюры картинок, Drag & Drop и Ctrl+V ---
function renderAttachments(attachments) {
  imagesGalleryEl.innerHTML = '';
  attachmentsBarEl.innerHTML = '';

  attachments.forEach(att => {
    if (isImageFile(att.name)) {
      const card = document.createElement('div');
      card.className = 'image-card';

      const img = document.createElement('img');
      img.alt = att.name;
      img.title = att.name;

      getAttachmentDataUrl(att).then(url => {
        if (url) {
          img.src = url;
          img.onclick = () => openLightbox(url, att.name, att.path);
        }
      });

      card.appendChild(img);

      if (!activeNoteReadOnly) {
        const actions = document.createElement('div');
        actions.className = 'image-card-actions';

        const insertBtn = document.createElement('button');
        insertBtn.className = 'img-act-btn';
        insertBtn.textContent = 'В текст';
        insertBtn.title = 'Вставить картинку в текст Markdown';
        insertBtn.onclick = (e) => {
          e.stopPropagation();
          const pos = contentInput.selectionStart;
          contentInput.setRangeText(`\n![${att.name}](attachment:${att.path})\n`, pos, pos, 'end');
          if (isPreviewMode) renderPreview();
          scheduleSave();
        };

        const delBtn = document.createElement('button');
        delBtn.className = 'img-act-btn del';
        delBtn.textContent = '×';
        delBtn.title = 'Удалить картинку';
        delBtn.onclick = (e) => { e.stopPropagation(); removeAttachment(att); };

        actions.appendChild(insertBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);
      }

      imagesGalleryEl.appendChild(card);
    } else {
      const chip = document.createElement('div');
      chip.className = 'attachment-chip';

      const link = document.createElement('span');
      link.className = 'attachment-link';
      link.textContent = `📎 ${att.name}`;
      link.title = att.name;
      link.onclick = () => openAttachment(att);

      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'attachment-size';
      sizeSpan.textContent = formatSize(att.size);

      chip.appendChild(link);
      if (att.size) chip.appendChild(sizeSpan);

      if (!activeNoteReadOnly) {
        const removeBtn = document.createElement('button');
        removeBtn.className = 'attachment-remove';
        removeBtn.textContent = '×';
        removeBtn.onclick = () => removeAttachment(att);
        chip.appendChild(removeBtn);
      }

      attachmentsBarEl.appendChild(chip);
    }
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
  if (activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  imageUrlCache.delete(att.path);
  if (tauriInvoke) {
    try { await tauriInvoke('delete_file', { relPath: att.path }); } catch {}
  }
  current.attachments = (current.attachments || []).filter(a => a.path !== att.path);
  current.updated_at = new Date().toISOString();
  await saveNoteToDisk(current);
  renderAttachments(current.attachments);
  renderSidebarTree();
}

async function uploadFiles(fileList) {
  if (activeNoteReadOnly) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current || !fileList.length) return;

  const files = Array.from(fileList);
  current.attachments = current.attachments || [];
  uploadProgressEl.classList.add('visible');

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
    const safePath = `${current.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;

    uploadProgressNameEl.textContent = files.length > 1 ? `Копирование (${i + 1}/${files.length}): ${file.name}` : `Копирование: ${file.name}`;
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
      current.attachments.push({ name: file.name, path: safePath, size: file.size, mime: file.type || '' });
      uploadProgressPercentEl.textContent = '100%';
      uploadProgressFillEl.style.width = '100%';
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'Ошибка сохранения файла';
    }
  }

  uploadProgressEl.classList.remove('visible');
  current.updated_at = new Date().toISOString();
  await saveNoteToDisk(current);
  statusEl.textContent = 'Сохранено';
  renderAttachments(current.attachments);
  renderSidebarTree();
}

attachBtn.onclick = () => { if (!activeNoteReadOnly) fileInput.click(); };
fileInput.addEventListener('change', () => {
  uploadFiles(fileInput.files);
  fileInput.value = '';
});

// Drag & Drop на область редактора
let dragCounter = 0;
editorFieldsEl.addEventListener('dragenter', (e) => {
  if (activeNoteReadOnly) return;
  e.preventDefault();
  dragCounter++;
  editorFieldsEl.classList.add('drag-over');
});
editorFieldsEl.addEventListener('dragover', (e) => {
  if (!activeNoteReadOnly) e.preventDefault();
});
editorFieldsEl.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    editorFieldsEl.classList.remove('drag-over');
  }
});
editorFieldsEl.addEventListener('drop', (e) => {
  if (activeNoteReadOnly) return;
  e.preventDefault();
  dragCounter = 0;
  editorFieldsEl.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
});

// Вставка скриншотов через Ctrl + V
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
    uploadFiles(pastedFiles);
  }
});

initApp();
