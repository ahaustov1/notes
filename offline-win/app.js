marked.setOptions({ breaks: true, gfm: true });

const tauriInvoke = window.__TAURI__?.core?.invoke || null;

let notes = [];
let noteLinks = [];
let graphs = [];
let activeNoteId = null;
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
let wikiReplaceOpenBrackets = false;
let lightboxCurrentPath = null;
let persistQueue = Promise.resolve();

// Кэш data-URL для локальных картинок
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
const lightboxOpenExternal = document.getElementById('lightboxOpenExternal');

const wikiPickerModal = document.getElementById('wikiPickerModal');
const wikiPickerSearch = document.getElementById('wikiPickerSearch');
const wikiPickerList = document.getElementById('wikiPickerList');

// --- Утилиты ---
function nextId(list) {
  return list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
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

// --- Локальное хранилище (data/db.json через Tauri) ---
async function loadAllData() {
  try {
    let raw = '';
    if (tauriInvoke) {
      raw = await tauriInvoke('load_db');
      const dataPath = await tauriInvoke('get_data_dir_path');
      storageInfoEl.textContent = 'Локальная база';
      storageInfoEl.title = dataPath;
    } else {
      raw = localStorage.getItem('offline_kb_db') || '{"notes":[],"note_links":[],"graphs":[]}';
    }
    const parsed = JSON.parse(raw || '{}');
    notes = Array.isArray(parsed.notes) ? parsed.notes : [];
    noteLinks = Array.isArray(parsed.note_links) ? parsed.note_links : [];
    graphs = Array.isArray(parsed.graphs) ? parsed.graphs : [];
    sortNotes();
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Ошибка чтения базы';
  }
  refreshUI();
}

function persistDb() {
  sortNotes();
  const payload = JSON.stringify({ notes, note_links: noteLinks, graphs }, null, 2);
  persistQueue = persistQueue.then(async () => {
    try {
      if (tauriInvoke) {
        await tauriInvoke('save_db', { json: payload });
      } else {
        localStorage.setItem('offline_kb_db', payload);
      }
      statusEl.textContent = 'Сохранено локально';
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'Ошибка сохранения';
    }
  });
  return persistQueue;
}

function refreshUI(skipEditorInputs = false) {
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
      renderAttachments(current.attachments || []);
      renderLinksPanel(current);
      renderNoteGraphsBar(current);
      if (!skipEditorInputs) {
        titleInput.value = current.title || '';
        tagsInput.value = (current.tags || []).join(', ');
        contentInput.value = current.content || '';
        if (isPreviewMode) renderPreview();
      }
    }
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
    opt.textContent = n.title.trim() || `Заметка #${n.id}`;
    if (n.id === note.parent_id) opt.selected = true;
    parentSelect.appendChild(opt);
  });
}

parentSelect.addEventListener('change', async () => {
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  current.parent_id = parentSelect.value ? Number(parentSelect.value) : null;
  current.updated_at = new Date().toISOString();
  await persistDb();
  refreshUI(true);
});

// --- Создание, выбор и удаление заметок ---
async function createNote(parentId = null, initialTitle = '') {
  const now = new Date().toISOString();
  const newNote = {
    id: nextId(notes),
    title: initialTitle,
    content: '',
    attachments: [],
    is_pinned: false,
    tags: selectedTags.size > 0 ? [...selectedTags] : [],
    parent_id: parentId,
    created_at: now,
    updated_at: now
  };
  notes.unshift(newNote);
  await persistDb();
  setGraphMode(false);
  setPreviewMode(false);
  selectNote(newNote.id);
  titleInput.focus();
}

document.getElementById('newNoteBtn').onclick = () => createNote(null);
document.getElementById('addChildBtn').onclick = () => {
  if (activeNoteId) {
    collapsedIds.delete(activeNoteId);
    createNote(activeNoteId);
  }
};

function selectNote(id) {
  activeNoteId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;

  setGraphMode(false);
  emptyStateEl.style.display = 'none';
  editorFieldsEl.style.display = 'flex';
  titleInput.value = note.title || '';
  tagsInput.value = (note.tags || []).join(', ');
  contentInput.value = note.content || '';
  updatePinButton(note.is_pinned);
  renderBreadcrumbs(note);
  renderParentSelect(note);
  renderAttachments(note.attachments || []);
  renderLinksPanel(note);
  renderNoteGraphsBar(note);
  if (isPreviewMode) renderPreview();
  statusEl.textContent = 'Сохранено локально';
  appEl.classList.add('mobile-edit');
  renderSidebarTree();
}

function closeEditor() {
  activeNoteId = null;
  emptyStateEl.style.display = isGraphMode ? 'none' : 'flex';
  editorFieldsEl.style.display = 'none';
  appEl.classList.remove('mobile-edit');
  renderSidebarTree();
}

document.getElementById('deleteBtn').onclick = async () => {
  if (!activeNoteId) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  if (!confirm(`Удалить заметку «${current.title.trim() || 'Без названия'}»?`)) return;

  for (const att of (current.attachments || [])) {
    imageUrlCache.delete(att.path);
    if (tauriInvoke) {
      try { await tauriInvoke('delete_file', { relPath: att.path }); } catch {}
    }
  }

  const delId = activeNoteId;
  notes = notes.filter(n => n.id !== delId);
  notes.forEach(n => { if (n.parent_id === delId) n.parent_id = null; });
  noteLinks = noteLinks.filter(l => l.source_id !== delId && l.target_id !== delId);
  graphs.forEach(g => {
    g.note_ids = (g.note_ids || []).filter(id => Number(id) !== delId);
  });

  closeEditor();
  await persistDb();
  refreshUI();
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

function scheduleSave() {
  if (!activeNoteId) return;
  statusEl.textContent = 'Сохранение...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const current = notes.find(n => n.id === activeNoteId);
    if (!current) return;
    current.title = titleInput.value;
    current.tags = parseTags(tagsInput.value);
    current.content = contentInput.value;
    current.updated_at = new Date().toISOString();
    await persistDb();
    refreshUI(true);
  }, 300);
}

titleInput.addEventListener('input', scheduleSave);
tagsInput.addEventListener('input', scheduleSave);
contentInput.addEventListener('input', () => {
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
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  current.is_pinned = !current.is_pinned;
  updatePinButton(current.is_pinned);
  await persistDb();
  refreshUI(true);
};

// --- Парсинг [[Wiki-ссылок]] ---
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

// --- Окно выбора заметки для [[Wiki-ссылки]] ---
function openWikiPicker(replaceBrackets = false) {
  wikiReplaceOpenBrackets = replaceBrackets;
  wikiPickerSearch.value = '';
  renderWikiPickerList();
  wikiPickerModal.style.display = 'flex';
  wikiPickerSearch.focus();
}

function closeWikiPicker() {
  wikiPickerModal.style.display = 'none';
  contentInput.focus();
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
    item.innerHTML = `<div class="picker-item-title">${title}</div><div class="picker-item-path">${getNotePathString(n)}</div>`;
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
    formatBarEl.style.display = 'flex';
    previewEl.style.display = 'none';
    modeToggleBtn.textContent = '👁 Просмотр';
    modeToggleBtn.className = 'btn btn-secondary';
  }
}

modeToggleBtn.onclick = () => setPreviewMode(!isPreviewMode);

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
    const display = (target ? (target.title.trim() || token.label) : token.label).replace(/"/g, '&quot;');
    const idAttr = target ? `data-wiki-id="${target.id}"` : (token.id ? `data-wiki-id="${token.id}"` : '');
    return `<a href="#" class="${cls}" ${idAttr} data-wiki="${token.label.replace(/"/g, '&quot;')}">${display}</a>`;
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
    cb.removeAttribute('disabled');
    cb.addEventListener('change', () => toggleCheckboxInMarkdown(index, cb.checked));
  });

  previewEl.querySelectorAll('a').forEach(a => {
    const wikiId = a.getAttribute('data-wiki-id');
    const wikiTitle = a.getAttribute('data-wiki');
    if (wikiId || wikiTitle) {
      a.onclick = (e) => {
        e.preventDefault();
        const target = resolveWikiTarget({ id: wikiId ? Number(wikiId) : null, label: wikiTitle || '' });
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
  let currentIndex = 0;
  contentInput.value = contentInput.value.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (match, p1, p2, p3) => {
    if (currentIndex++ === targetIndex) return `${p1}${isChecked ? 'x' : ' '}${p3}`;
    return match;
  });
  scheduleSave();
}

formatBarEl.addEventListener('click', (e) => {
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
    opt.textContent = `${n.title.trim() || `Заметка #${n.id}`} (${getNotePathString(n)})`;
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

  if (linkId) {
    const delBtn = document.createElement('button');
    delBtn.className = 'link-chip-del';
    delBtn.textContent = '×';
    delBtn.title = 'Удалить связь';
    delBtn.onclick = async () => {
      noteLinks = noteLinks.filter(l => l.id !== linkId);
      await persistDb();
      refreshUI(true);
    };
    chip.appendChild(delBtn);
  }

  linksListEl.appendChild(chip);
}

async function createNoteLink(sourceId, targetId, relationType) {
  if (sourceId === targetId) return;
  const exists = noteLinks.some(l => l.source_id === sourceId && l.target_id === targetId && l.relation_type === relationType);
  if (exists) return;
  noteLinks.push({
    id: nextId(noteLinks),
    source_id: sourceId,
    target_id: targetId,
    relation_type: relationType,
    created_at: new Date().toISOString()
  });
  await persistDb();
  refreshUI(true);
}

document.getElementById('addLinkBtn').onclick = async () => {
  if (!activeNoteId || !linkTargetSelect.value) return;
  await createNoteLink(activeNoteId, Number(linkTargetSelect.value), linkTypeSelect.value);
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

function setGraphMode(enabled) {
  isGraphMode = enabled;
  graphToggleBtn.className = 'btn ' + (enabled ? 'btn-active' : 'btn-secondary');
  if (!enabled) setGraphLinkMode(false);

  if (enabled) {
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
document.getElementById('closeGraphBtn').onclick = () => setGraphMode(false);

function renderGraphSelect() {
  if (activeGraphId !== 'all' && !graphs.some(g => String(g.id) === String(activeGraphId))) {
    activeGraphId = 'all';
  }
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
      label.innerHTML = `<input type="checkbox" value="${n.id}" /> <span>${(n.title.trim() || 'Без названия')}</span>`;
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

  const newGraph = {
    id: nextId(graphs),
    name,
    filter_type,
    filter_value,
    note_ids,
    created_at: new Date().toISOString()
  };
  graphs.push(newGraph);
  activeGraphId = String(newGraph.id);
  graphCreatorEl.style.display = 'none';
  await persistDb();
  refreshUI(true);
};

deleteGraphBtn.onclick = async () => {
  if (activeGraphId === 'all') return;
  if (!confirm('Удалить этот граф? (Сами заметки не удалятся)')) return;
  graphs = graphs.filter(g => String(g.id) !== String(activeGraphId));
  activeGraphId = 'all';
  await persistDb();
  refreshUI(true);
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
    chip.title = isManual
      ? 'Убрать из графа'
      : (isAuto ? 'Входит автоматически по тегу/ветке (клик — закрепить вручную)' : 'Добавить в граф');

    chip.onclick = () => toggleNoteInGraph(g.id, note.id);
    noteGraphsBarEl.appendChild(chip);
  });
}

async function toggleNoteInGraph(graphId, noteId) {
  const g = graphs.find(item => item.id === graphId);
  if (!g) return;
  const currentIds = (g.note_ids || []).map(Number);
  g.note_ids = currentIds.includes(noteId)
    ? currentIds.filter(id => id !== noteId)
    : [...currentIds, noteId];
  await persistDb();
  refreshUI(true);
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
              noteLinks = noteLinks.filter(l => l.id !== linkId);
              await persistDb();
              refreshUI(true);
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
      card.appendChild(img);
      card.appendChild(actions);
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

      const removeBtn = document.createElement('button');
      removeBtn.className = 'attachment-remove';
      removeBtn.textContent = '×';
      removeBtn.onclick = () => removeAttachment(att);

      chip.appendChild(link);
      if (att.size) chip.appendChild(sizeSpan);
      chip.appendChild(removeBtn);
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
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  imageUrlCache.delete(att.path);
  if (tauriInvoke) {
    try { await tauriInvoke('delete_file', { relPath: att.path }); } catch {}
  }
  current.attachments = (current.attachments || []).filter(a => a.path !== att.path);
  current.updated_at = new Date().toISOString();
  await persistDb();
  refreshUI(true);
}

async function uploadFiles(fileList) {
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
  await persistDb();
  refreshUI(true);
}

document.getElementById('attachBtn').onclick = () => fileInput.click();
fileInput.addEventListener('change', () => {
  uploadFiles(fileInput.files);
  fileInput.value = '';
});

// Drag & Drop на область редактора
let dragCounter = 0;
editorFieldsEl.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  editorFieldsEl.classList.add('drag-over');
});
editorFieldsEl.addEventListener('dragover', (e) => e.preventDefault());
editorFieldsEl.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    editorFieldsEl.classList.remove('drag-over');
  }
});
editorFieldsEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  editorFieldsEl.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
});

// Вставка скриншотов через Ctrl + V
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
    uploadFiles(pastedFiles);
  }
});

// Старт приложения
loadAllData();
