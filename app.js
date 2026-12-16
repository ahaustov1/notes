const SUPABASE_URL = 'https://vvlfstpwmdormjroiwhu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Xl_KFIYF5d3O5b2gDv4r3g_7pqOrU3X';
const BUCKET = 'note-files';

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
marked.setOptions({ breaks: true, gfm: true });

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
let navStack = [];
let saveTimer = null;
let realtimeChannel = null;
let networkInstance = null;
let wikiReplaceOpenBrackets = false;

// Кэш временных ссылок на файлы (чтобы картинки не мигали при сохранении)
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
const lightboxDownload = document.getElementById('lightboxDownload');

const wikiPickerModal = document.getElementById('wikiPickerModal');
const wikiPickerSearch = document.getElementById('wikiPickerSearch');
const wikiPickerList = document.getElementById('wikiPickerList');

// --- Утилиты ---
function isImageFile(name) {
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name || '');
}

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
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
      renderAttachments(current.attachments || []);
      renderLinksPanel(current);
      renderNoteGraphsBar(current);
      const isEditing = [titleInput, tagsInput, contentInput].includes(document.activeElement);
      if (!isEditing) {
        titleInput.value = current.title || '';
        tagsInput.value = (current.tags || []).join(', ');
        contentInput.value = current.content || '';
        if (isPreviewMode) renderPreview();
      }
    }
  }
}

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
async function createNote(parentId = null) {
  const initialTags = selectedTags.size > 0 ? [...selectedTags] : [];
  const { data, error } = await db
    .from('notes')
    .insert([{ title: '', content: '', attachments: [], is_pinned: false, tags: initialTags, parent_id: parentId }])
    .select()
    .single();

  if (!error && data) {
    notes.unshift(data);
    setGraphMode(false);
    setPreviewMode(false);
    renderTagsFilter();
    selectNote(data.id);
    titleInput.focus();
  }
}

document.getElementById('newNoteBtn').onclick = () => {
  navStack = [];
  createNote(null);
};

document.getElementById('addChildBtn').onclick = () => {
  if (activeNoteId) {
    collapsedIds.delete(activeNoteId);
    navStack.push({ type: 'note', id: activeNoteId });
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
  statusEl.textContent = 'Сохранено';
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
  const paths = (current?.attachments || []).map(a => a.path);
  if (paths.length) await db.storage.from(BUCKET).remove(paths);
  await db.from('notes').delete().eq('id', activeNoteId);
  navStack = [];
  closeEditor();
  loadAllData();
};

document.getElementById('backBtn').onclick = () => {
  navStack = [];
  appEl.classList.remove('mobile-edit');
};

document.getElementById('graphBackBtn').onclick = () => {
  navStack = [];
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
    const parsedTags = parseTags(tagsInput.value);
    const { error } = await db
      .from('notes')
      .update({
        title: titleInput.value,
        tags: parsedTags,
        content: contentInput.value,
        updated_at: new Date().toISOString()
      })
      .eq('id', activeNoteId);
    statusEl.textContent = error ? 'Ошибка сохранения' : 'Сохранено';
  }, 500);
}

titleInput.addEventListener('input', scheduleSave);
tagsInput.addEventListener('input', scheduleSave);
contentInput.addEventListener('input', () => {
  scheduleSave();
  // Если пользователь только что ввёл "[[", открываем окно выбора заметки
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
  if (!activeNoteId) return;
  const current = notes.find(n => n.id === activeNoteId);
  if (!current) return;
  const nextPinned = !current.is_pinned;
  updatePinButton(nextPinned);
  await db.from('notes').update({ is_pinned: nextPinned }).eq('id', activeNoteId);
  loadAllData();
};

// --- Парсинг [[Wiki-ссылок]] (поддержка [[Название|id:123]] и старых [[Название]]) ---
function parseWikiToken(rawInner) {
  const idMatch = rawInner.match(/^(.*?)\|id:(\d+)$/);
  if (idMatch) {
    return { label: idMatch[1].trim(), id: Number(idMatch[2]) };
  }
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

  // 1. Встроенные картинки из вложений: ![alt](attachment:path)
  md = md.replace(/!\[([^\]]*)\]\(attachment:([^)]+)\)/g, (_, alt, path) => {
    const safeAlt = alt.replace(/"/g, '&quot;');
    const safePath = path.trim().replace(/"/g, '&quot;');
    return `<img alt="${safeAlt}" data-att-path="${safePath}" src="" />`;
  });

  // 2. [[Wiki-ссылки]]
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

  // Подгружаем Signed URL для встроенных картинок
  previewEl.querySelectorAll('img[data-att-path]').forEach(async (img) => {
    const path = img.getAttribute('data-att-path');
    const url = await getSignedUrl(path);
    if (url) {
      img.src = url;
      img.onclick = () => openLightbox(url, img.alt || 'Изображение');
    }
  });

  // Кликабельные чекбоксы
  previewEl.querySelectorAll('input[type="checkbox"]').forEach((cb, index) => {
    cb.removeAttribute('disabled');
    cb.addEventListener('change', () => toggleCheckboxInMarkdown(index, cb.checked));
  });

  // Кликабельные [[Wiki-ссылки]] и обычные ссылки
  previewEl.querySelectorAll('a').forEach(a => {
    const wikiId = a.getAttribute('data-wiki-id');
    const wikiTitle = a.getAttribute('data-wiki');
    if (wikiId || wikiTitle) {
      a.onclick = (e) => {
        e.preventDefault();
        const target = resolveWikiTarget({ id: wikiId ? Number(wikiId) : null, label: wikiTitle || '' });
        if (target) {
          navigateToNote(target.id);
        } else if (wikiTitle && confirm(`Заметка «${wikiTitle}» не найдена. Создать её?`)) {
          createNoteWithTitle(wikiTitle);
        }
      };
    } else {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  });
}

async function createNoteWithTitle(title) {
  const prevId = activeNoteId;
  const { data, error } = await db
    .from('notes')
    .insert([{ title, content: '', attachments: [], is_pinned: false, tags: [], parent_id: activeNoteId }])
    .select()
    .single();
  if (!error && data) {
    notes.unshift(data);
    if (prevId) navStack.push({ type: 'note', id: prevId });
    selectNote(data.id);
  }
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

  // Обратные [[Wiki-ссылки]] (по ID и по названию)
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

// --- Несколько графов, создание/удаление связей на графе ---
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
document.getElementById('closeGraphBtn').onclick = () => {
  setGraphMode(false);
  if (window.innerWidth <= 760) appEl.classList.remove('mobile-edit');
};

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

  const { data, error } = await db
    .from('graphs')
    .insert([{ name, filter_type, filter_value, note_ids }])
    .select()
    .single();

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
  const nextIds = currentIds.includes(noteId)
    ? currentIds.filter(id => id !== noteId)
    : [...currentIds, noteId];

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
    graphCanvasEl.innerHTML = '<div style="padding:20px;color:#ef4444;">Библиотека графа (vis-network) не загрузилась. Проверь консоль (F12).</div>';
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

  // 1. Ветки (иерархия)
  visibleNotes.forEach(n => {
    if (n.parent_id && visibleMap.has(n.parent_id)) {
      edgesData.push({ id: `tree_${n.parent_id}_${n.id}`, from: n.parent_id, to: n.id, color: '#6b7280', width: 2 });
    }
  });

  // 2. Явные зависимости (с возможностью удаления по клику)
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

  // 3. [[Wiki-ссылки]]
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
      // Клик по узлу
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

      // Клик по стрелке зависимости — удаление связи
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
    if (lightboxModal.style.display !== 'none') closeLightbox();
    if (wikiPickerModal.style.display !== 'none') closeWikiPicker();
  }
});

// --- Файлы, миниатюры картинок, Drag & Drop и Ctrl+V ---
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

      getSignedUrl(att.path).then(url => {
        if (url) {
          img.src = url;
          img.onclick = () => openLightbox(url, att.name);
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
  await db.from('notes').update({ attachments: updated, updated_at: new Date().toISOString() }).eq('id', activeNoteId);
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

async function uploadFiles(fileList) {
  if (!activeNoteId || !fileList.length) return;
  const { data: { session } } = await db.auth.getSession();
  if (!session) return;

  const current = notes.find(n => n.id === activeNoteId);
  const updated = [...(current?.attachments || [])];
  const files = Array.from(fileList);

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
      updated.push({ name: file.name, path: safePath, size: file.size });
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'Ошибка загрузки';
    }
  }

  uploadProgressEl.classList.remove('visible');
  await db.from('notes').update({ attachments: updated, updated_at: new Date().toISOString() }).eq('id', activeNoteId);
  statusEl.textContent = 'Сохранено';
  loadAllData();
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

// --- Обработка системного жеста/кнопки «Назад» в Android (Capacitor) ---
function handleSystemBack() {
  if (lightboxModal.style.display !== 'none') {
    closeLightbox();
    return true;
  }
  if (wikiPickerModal.style.display !== 'none') {
    closeWikiPicker();
    return true;
  }
  if (tagsDropdownEl.classList.contains('open')) {
    tagsDropdownEl.classList.remove('open');
    return true;
  }
  if (graphCreatorEl.style.display !== 'none') {
    graphCreatorEl.style.display = 'none';
    return true;
  }

  if (isGraphMode) {
    if (isGraphLinkMode) {
      setGraphLinkMode(false);
      return true;
    }
    setGraphMode(false);
    appEl.classList.remove('mobile-edit');
    return true;
  }

  if (navStack.length > 0) {
    const prev = navStack.pop();
    if (prev.type === 'graph') {
      setGraphMode(true);
      return true;
    }
    if (prev.type === 'note' && notes.some(n => n.id === prev.id)) {
      selectNote(prev.id);
      return true;
    }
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
      if (typeof CapApp.minimizeApp === 'function') {
        CapApp.minimizeApp();
      } else {
        CapApp.exitApp();
      }
    }
  });
}

if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js');
}
