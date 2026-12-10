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
let collapsedIds = new Set();
let saveTimer = null;
let realtimeChannel = null;
let networkInstance = null;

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
  if (!tagsDropdownEl.contains(e.target)) {
    tagsDropdownEl.classList.remove('open');
  }
});

function renderTagsFilter() {
  const allTags = [...new Set(notes.flatMap(n => n.tags || []))].sort();
  [...selectedTags].forEach(t => {
    if (!allTags.includes(t)) selectedTags.delete(t);
  });

  if (!allTags.length) {
    tagsDropdownEl.style.display = 'none';
    tagsDropdownEl.classList.remove('open', 'has-selection');
    return;
  }

  tagsDropdownEl.style.display = 'block';
  tagsDropdownEl.classList.toggle('has-selection', selectedTags.size > 0);

  if (selectedTags.size === 0) {
    tagsDropdownLabel.textContent = 'Теги: Все';
  } else if (selectedTags.size <= 2) {
    tagsDropdownLabel.textContent = 'Теги: ' + [...selectedTags].map(t => '#' + t).join(', ');
  } else {
    tagsDropdownLabel.textContent = `Выбрано тегов: ${selectedTags.size}`;
  }

  tagsDropdownMenu.innerHTML = '';

  if (selectedTags.size > 0) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tags-dropdown-clear';
    clearBtn.textContent = '× Сбросить выбор';
    clearBtn.onclick = () => {
      selectedTags.clear();
      renderTagsFilter();
      renderSidebarTree();
    };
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
      if (kids.length > 0 && !collapsedIds.has(note.id)) {
        renderBranch(note.id, depth + 1);
      }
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
  closeEditor();
  loadAllData();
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
contentInput.addEventListener('input', scheduleSave);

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

// --- Markdown, чеклисты и [[Wiki-ссылки]] ---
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

function renderPreview() {
  const withWikiLinks = (contentInput.value || '*Пустая заметка*').replace(/\[\[([^\]]+)\]\]/g, (_, name) => {
    const target = notes.find(n => (n.title || '').trim().toLowerCase() === name.trim().toLowerCase());
    const cls = target ? 'wiki-link' : 'wiki-link missing';
    return `<a href="#" class="${cls}" data-wiki="${name.trim().replace(/"/g, '&quot;')}">${name.trim()}</a>`;
  });

  previewEl.innerHTML = DOMPurify.sanitize(marked.parse(withWikiLinks), { ADD_ATTR: ['data-wiki'] });

  previewEl.querySelectorAll('input[type="checkbox"]').forEach((cb, index) => {
    cb.removeAttribute('disabled');
    cb.addEventListener('change', () => toggleCheckboxInMarkdown(index, cb.checked));
  });

  previewEl.querySelectorAll('a').forEach(a => {
    const wikiTitle = a.getAttribute('data-wiki');
    if (wikiTitle) {
      a.onclick = (e) => {
        e.preventDefault();
        const target = notes.find(n => (n.title || '').trim().toLowerCase() === wikiTitle.toLowerCase());
        if (target) {
          selectNote(target.id);
        } else if (confirm(`Заметка «${wikiTitle}» не найдена. Создать её?`)) {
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
  const { data, error } = await db
    .from('notes')
    .insert([{ title, content: '', attachments: [], is_pinned: false, tags: [], parent_id: activeNoteId }])
    .select()
    .single();
  if (!error && data) {
    notes.unshift(data);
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
  else if (type === 'wikilink') replacement = `[[${selected || 'Название заметки'}]]`;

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
    opt.textContent = n.title.trim() || `Заметка #${n.id}`;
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

  const titleLower = (note.title || '').trim().toLowerCase();
  if (titleLower) {
    notes.forEach(other => {
      if (other.id === note.id) return;
      const matches = [...(other.content || '').matchAll(/\[\[([^\]]+)\]\]/g)];
      if (matches.some(m => m[1].trim().toLowerCase() === titleLower)) {
        appendLinkChip('← Упоминается в', other, null);
      }
    });
  }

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
      await db.from('note_links').delete().eq('id', linkId);
      loadAllData();
    };
    chip.appendChild(delBtn);
  }

  linksListEl.appendChild(chip);
}

document.getElementById('addLinkBtn').onclick = async () => {
  if (!activeNoteId || !linkTargetSelect.value) return;
  const targetId = Number(linkTargetSelect.value);
  const relationType = linkTypeSelect.value;

  const exists = noteLinks.some(l => l.source_id === activeNoteId && l.target_id === targetId && l.relation_type === relationType);
  if (exists) return;

  await db.from('note_links').insert([{ source_id: activeNoteId, target_id: targetId, relation_type: relationType }]);
  loadAllData();
};

// --- Несколько графов, привязка из редактора и отрисовка ---
function setGraphMode(enabled) {
  isGraphMode = enabled;
  graphToggleBtn.className = 'btn ' + (enabled ? 'btn-active' : 'btn-secondary');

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
  if (graph.filter_type === 'tag') {
    return (note.tags || []).includes(graph.filter_value);
  }
  if (graph.filter_type === 'branch') {
    return getDescendantIds(Number(graph.filter_value)).has(note.id);
  }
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
  const exists = currentIds.includes(noteId);
  const nextIds = exists
    ? currentIds.filter(id => id !== noteId)
    : [...currentIds, noteId];

  statusEl.textContent = 'Сохранение...';
  const { error } = await db
    .from('graphs')
    .update({ note_ids: nextIds })
    .eq('id', graphId);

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
      background: n.id === activeNoteId ? '#3b82f6' : '#262626',
      border: n.is_pinned ? '#f59e0b' : '#4b5563',
      highlight: { background: '#2563eb', border: '#93c5fd' }
    },
    font: { color: '#e4e4e4', size: 13 }
  }));

  const edgesData = [];

  // 1. Ветки (иерархия)
  visibleNotes.forEach(n => {
    if (n.parent_id && visibleMap.has(n.parent_id)) {
      edgesData.push({ from: n.parent_id, to: n.id, color: '#6b7280', width: 2 });
    }
  });

  // 2. Явные зависимости
  noteLinks.forEach(l => {
    if (visibleMap.has(l.source_id) && visibleMap.has(l.target_id)) {
      edgesData.push({
        from: l.source_id,
        to: l.target_id,
        label: RELATION_LABELS[l.relation_type] || '',
        arrows: 'to',
        color: '#f59e0b',
        font: { color: '#fbbf24', size: 10, strokeWidth: 0 }
      });
    }
  });

  // 3. [[Wiki-ссылки]]
  visibleNotes.forEach(n => {
    const matches = [...(n.content || '').matchAll(/\[\[([^\]]+)\]\]/g)];
    matches.forEach(m => {
      const target = visibleNotes.find(t => (t.title || '').trim().toLowerCase() === m[1].trim().toLowerCase());
      if (target && target.id !== n.id) {
        edgesData.push({ from: n.id, to: target.id, arrows: 'to', dashes: true, color: '#3b82f6' });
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
    networkInstance.on('click', (params) => {
      if (params.nodes.length) selectNote(params.nodes[0]);
    });
    networkInstance.once('stabilizationIterationsDone', () => networkInstance.fit());
  });
}

// --- Файлы и прогресс-бар ---
function renderAttachments(attachments) {
  attachmentsBarEl.innerHTML = '';
  attachments.forEach(att => {
    const chip = document.createElement('div');
    chip.className = 'attachment-chip';

    const link = document.createElement('span');
    link.className = 'attachment-link';
    link.textContent = `📎 ${att.name}`;
    link.title = att.name;
    link.onclick = () => openAttachment(att);

    const removeBtn = document.createElement('button');
    removeBtn.className = 'attachment-remove';
    removeBtn.textContent = '×';
    removeBtn.onclick = () => removeAttachment(att);

    chip.appendChild(link);
    chip.appendChild(removeBtn);
    attachmentsBarEl.appendChild(chip);
  });
}

async function openAttachment(att) {
  statusEl.textContent = 'Открытие файла...';
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(att.path, 60);
  statusEl.textContent = 'Сохранено';
  if (error) { alert('Не удалось открыть файл'); return; }
  window.open(data.signedUrl, '_blank');
}

async function removeAttachment(att) {
  if (!activeNoteId) return;
  statusEl.textContent = 'Удаление файла...';
  await db.storage.from(BUCKET).remove([att.path]);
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

document.getElementById('attachBtn').onclick = () => fileInput.click();

fileInput.addEventListener('change', async () => {
  if (!activeNoteId || !fileInput.files.length) return;
  const { data: { session } } = await db.auth.getSession();
  if (!session) return;

  const current = notes.find(n => n.id === activeNoteId);
  const updated = [...(current?.attachments || [])];
  const files = Array.from(fileInput.files);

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

  fileInput.value = '';
  uploadProgressEl.classList.remove('visible');
  await db.from('notes').update({ attachments: updated, updated_at: new Date().toISOString() }).eq('id', activeNoteId);
  statusEl.textContent = 'Сохранено';
  loadAllData();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}
