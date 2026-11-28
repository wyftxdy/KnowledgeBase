import {
  NotebookStore, createNote, createNotebook, updateNote, openNote, updateNotebook, deleteNotebook,
  setNoteTags, addAttachment, removeAttachment, softDeleteNote, restoreNote, permanentlyDeleteNote,
  saveDraft, getRecoverableDraft, clearDraft, searchNotes, makeSnippet
} from './core.js';

const store = new NotebookStore();
let activeNoteId = null;
let currentView = 'all';
let currentNotebookId = 'all';
let currentSort = 'updated';
let favoriteOnly = false;
let editMode = 'edit';
let autosaveTimer;
let draftTimer;
let editingNotebookId = null;

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const els = {
  workspaceName: $('#workspaceName'), workspaceDialog: $('#workspaceDialog'), workspaceNameInput: $('#workspaceNameInput'), workspacePathInput: $('#workspacePathInput'),
  notebookTree: $('#notebookTree'), noteList: $('#noteList'), emptyList: $('#emptyList'), search: $('#searchInput'), tagFilter: $('#tagFilter'), favoriteFilter: $('#favoriteFilter'),
  viewTitle: $('#viewTitle'), viewEyebrow: $('#viewEyebrow'), allCount: $('#allCount'), favoriteCount: $('#favoriteCount'), trashCount: $('#trashCount'),
  editor: $('#editorPane'), title: $('#noteTitle'), exportNote: $('#exportNote'), restoreNote: $('#restoreNote'), body: $('#markdownEditor'), preview: $('#markdownPreview'), subtitle: $('#noteSubtitle'), tagRow: $('#tagRow'),
  crumbView: $('#crumbView'), crumbNotebook: $('#crumbNotebook'), saveState: $('#saveState'), toggleFavorite: $('#toggleFavorite'), attachmentsPanel: $('#attachmentsPanel'), attachmentList: $('#attachmentList'), attachmentCount: $('#attachmentCount'),
  notebookDialog: $('#notebookDialog'), notebookDialogTitle: $('#notebookDialogTitle'), notebookName: $('#notebookNameInput'), notebookParent: $('#notebookParentInput'), moveDialog: $('#moveDialog'), moveNotebook: $('#moveNotebookInput'), toast: $('#toast'),
  backupInput: $('#backupInput'), markdownImport: $('#markdownImportInput')
};

function persist() { store.persist(); renderAll(); }
function showToast(message) { els.toast.textContent = message; els.toast.classList.add('show'); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => els.toast.classList.remove('show'), 2300); }
function setSaveState(type, text) { els.saveState.className = `save-state ${type || ''}`; els.saveState.querySelector('span').textContent = text; }
function activeNote() { return store.workspace.notes.find(note => note.id === activeNoteId && !note.deletedAt) || null; }
function selectedNote() { return store.workspace.notes.find(note => note.id === activeNoteId) || null; }
function notebookName(id) { return store.workspace.notebooks.find(book => book.id === id)?.name || '收件箱'; }
function visibleNotes() {
  const isTrash = currentView === 'trash';
  return searchNotes(store.workspace, { query: els.search.value, notebookId: currentNotebookId, tag: els.tagFilter.value, favorite: favoriteOnly || currentView === 'favorite', sort: currentView === 'recent' ? 'opened' : currentSort, includeTrash: isTrash });
}

function renderAll() {
  renderWorkspace(); renderNavigation(); renderFilters(); renderNotes(); renderEditor();
}
function renderWorkspace() { els.workspaceName.textContent = store.workspace.name; els.workspaceNameInput.value = store.workspace.name; els.workspacePathInput.value = store.workspace.path || ''; }
function renderNavigation() {
  const notes = store.workspace.notes;
  els.allCount.textContent = notes.filter(note => !note.deletedAt).length;
  els.favoriteCount.textContent = notes.filter(note => !note.deletedAt && note.isFavorite).length;
  els.trashCount.textContent = notes.filter(note => note.deletedAt).length;
  $$('.nav-item[data-view]').forEach(item => item.classList.toggle('active', item.dataset.view === currentView));
  $$('.nav-item[data-notebook]').forEach(item => item.classList.toggle('active', item.dataset.notebook === currentNotebookId));
  const roots = store.workspace.notebooks.filter(book => !book.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  els.notebookTree.innerHTML = roots.map(book => renderNotebook(book, 0)).join('');
  $$('.notebook-item').forEach(item => {
    item.addEventListener('click', () => { currentView = 'all'; currentNotebookId = item.dataset.id; activeNoteId = null; renderAll(); });
    item.addEventListener('dblclick', event => { event.preventDefault(); openNotebookDialog(item.dataset.id); });
    item.addEventListener('contextmenu', event => { event.preventDefault(); if (window.confirm('删除这个笔记本？其中的笔记会移动到收件箱。')) { deleteNotebook(store.workspace, item.dataset.id); currentNotebookId = 'all'; activeNoteId = null; persist(); showToast('笔记本已删除'); } });
  });
}
function renderNotebook(book, depth) {
  const children = store.workspace.notebooks.filter(item => item.parentId === book.id).sort((a, b) => a.sortOrder - b.sortOrder);
  return `<button class="nav-item notebook-item ${depth ? 'child' : ''}" data-id="${book.id}" title="${escapeHtml(book.name)}">▣ <span>${escapeHtml(book.name)}</span><em>${store.workspace.notes.filter(note => !note.deletedAt && note.notebookId === book.id).length}</em></button>${children.map(child => renderNotebook(child, depth + 1)).join('')}`;
}
function renderFilters() {
  const tags = [...new Set(store.workspace.tags.map(tag => tag.name))].sort((a, b) => a.localeCompare(b, 'zh'));
  const current = els.tagFilter.value;
  els.tagFilter.innerHTML = '<option value="all">所有标签</option>' + tags.map(tag => `<option value="${escapeAttribute(tag)}"># ${escapeHtml(tag)}</option>`).join('');
  els.tagFilter.value = tags.includes(current) ? current : 'all';
  els.favoriteFilter.classList.toggle('active', favoriteOnly);
  const titles = { all: ['ALL NOTES', '全部笔记'], favorite: ['FAVORITES', '我的收藏'], recent: ['RECENT', '最近使用'], trash: ['TRASH', '回收站'] };
  if (currentNotebookId !== 'all' && currentView === 'all') titles.all = ['NOTEBOOK', notebookName(currentNotebookId)];
  [els.viewEyebrow.textContent, els.viewTitle.textContent] = titles[currentView] || titles.all;
}
function renderNotes() {
  const notes = visibleNotes();
  els.emptyList.hidden = notes.length > 0;
  els.noteList.innerHTML = notes.map(note => {
    const selected = note.id === activeNoteId ? ' selected' : '';
    const star = note.isFavorite ? '<span class="card-star">★</span>' : '';
    return `<article class="note-card${selected}" data-id="${note.id}"><h3>${escapeHtml(note.title)}</h3><p>${escapeHtml(makeSnippet(note, els.search.value)) || '空白笔记'}</p><div class="note-meta"><span class="dot"></span>${escapeHtml(notebookName(note.notebookId))}<span>·</span>${formatDate(note.updatedAt)}${star}</div></article>`;
  }).join('');
  $$('.note-card').forEach(card => card.addEventListener('click', () => selectNote(card.dataset.id)));
}
function renderEditor() {
  const note = selectedNote();
  const disabled = !note || Boolean(note.deletedAt);
  [els.title, els.body].forEach(element => { element.disabled = disabled; });
  $$('.editor-actions button').forEach(button => { button.disabled = !note || (Boolean(note.deletedAt) && !['restoreNote', 'deleteNote'].includes(button.id)); });
  if (!note) {
    els.restoreNote.hidden = true; els.exportNote.hidden = true; els.deleteNote.textContent = '移入回收站'; els.title.value = ''; els.body.value = ''; els.preview.innerHTML = '<p class="empty-editor">从左侧选择一篇笔记，或点击 + 新建笔记。</p>'; els.subtitle.textContent = '选择一篇笔记开始编辑'; els.crumbNotebook.textContent = '收件箱'; els.tagRow.innerHTML = ''; els.attachmentsPanel.hidden = true; els.toggleFavorite.textContent = '☆'; setSaveState('', '已保存'); return;
  }
  els.restoreNote.hidden = !note.deletedAt; els.exportNote.hidden = Boolean(note.deletedAt); els.deleteNote.textContent = note.deletedAt ? '永久删除' : '移入回收站';
  els.title.value = note.title; els.body.value = note.body; els.subtitle.textContent = `最后编辑于 ${formatDate(note.updatedAt)} · ${readingMinutes(note.body)} 分钟阅读`; els.crumbNotebook.textContent = notebookName(note.notebookId); els.toggleFavorite.textContent = note.isFavorite ? '★ 已收藏' : '☆ 收藏'; els.toggleFavorite.classList.toggle('active', note.isFavorite);
  renderTags(note); renderAttachments(note); renderMode();
}
function renderTags(note) { els.tagRow.innerHTML = note.tags.map(tag => `<button class="tag tag-edit" data-tag="${escapeAttribute(tag)}"># ${escapeHtml(tag)} ×</button>`).join('') + '<button class="tag tag-edit" id="addTag">＋ 添加标签</button>'; $('#addTag').addEventListener('click', () => { const value = window.prompt('输入标签名称'); if (value?.trim()) { setNoteTags(store.workspace, note.id, [...note.tags, value]); persist(); } }); $$('.tag-edit[data-tag]').forEach(button => button.addEventListener('click', () => { setNoteTags(store.workspace, note.id, note.tags.filter(tag => tag !== button.dataset.tag)); persist(); })); }
function renderAttachments(note) { const attachments = store.workspace.attachments.filter(item => item.noteId === note.id); els.attachmentsPanel.hidden = attachments.length === 0; els.attachmentCount.textContent = attachments.length ? `（${attachments.length}）` : ''; els.attachmentList.innerHTML = attachments.map(item => `<div class="attachment-item"><img class="attachment-thumb" src="${item.dataUrl}" alt="${escapeAttribute(item.name)}"><span>${escapeHtml(item.name)}</span><button data-attachment="${item.id}">删除</button></div>`).join(''); $$('[data-attachment]').forEach(button => button.addEventListener('click', () => { if (removeAttachment(store.workspace, button.dataset.attachment)) { persist(); showToast('附件已删除'); } })); }
function renderMode() { const isPreview = editMode === 'preview'; els.body.hidden = isPreview; els.preview.hidden = !isPreview; if (isPreview) els.preview.innerHTML = markdownToHtml(resolveAttachmentLinks(els.body.value)); $$('.mode-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.mode === editMode)); }
function selectNote(noteId) { const note = currentView === 'trash' ? store.workspace.notes.find(item => item.id === noteId && item.deletedAt) : openNote(store.workspace, noteId); if (!note) return; activeNoteId = note.id; const recoverable = getRecoverableDraft(store.workspace, note.id); renderAll(); if (recoverable && window.confirm('发现一份更新的草稿，是否恢复？')) { els.body.value = recoverable.content; setSaveState('saving', '草稿已恢复'); scheduleSave(); } persist(); }
function createNewNote() { const note = createNote(store.workspace, { title: '未命名笔记', body: '', notebookId: currentNotebookId === 'all' ? store.workspace.notebooks[0]?.id : currentNotebookId }); activeNoteId = note.id; currentView = 'all'; persist(); els.title.focus(); }
function saveEditor() { const note = activeNote(); if (!note) return; setSaveState('saving', '保存中…'); updateNote(store.workspace, note.id, { title: els.title.value, body: els.body.value }); clearDraft(store.workspace, note.id); persist(); setSaveState('', '已保存'); }
function scheduleSave() { clearTimeout(autosaveTimer); setSaveState('saving', '自动保存中…'); autosaveTimer = setTimeout(saveEditor, 1200); }
function scheduleDraft() { const note = activeNote(); if (!note) return; clearTimeout(draftTimer); draftTimer = setTimeout(() => { saveDraft(store.workspace, note.id, els.body.value); store.persist(); setSaveState('saving', '草稿已保存'); }, 500); }
function handleBodyInput() { scheduleDraft(); scheduleSave(); }
function formatDate(value) { const date = new Date(value); const today = new Date(); if (date.toDateString() === today.toDateString()) return `今天 ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`; return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }); }
function readingMinutes(body) { return Math.max(1, Math.ceil(body.trim().length / 450)); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function escapeAttribute(value) { return escapeHtml(value).replace(/`/g, '&#96;'); }
function markdownToHtml(markdown) {
  const escaped = escapeHtml(markdown).replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>');
  return escaped.split('\n').map(line => {
    if (line.startsWith('### ')) return `<h3>${inlineMarkdown(line.slice(4))}</h3>`;
    if (line.startsWith('## ')) return `<h2>${inlineMarkdown(line.slice(3))}</h2>`;
    if (line.startsWith('# ')) return `<h1>${inlineMarkdown(line.slice(2))}</h1>`;
    if (/^> /.test(line)) return `<blockquote>${inlineMarkdown(line.slice(2))}</blockquote>`;
    if (/^- \[ \] /.test(line)) return `<p>☐ ${inlineMarkdown(line.slice(6))}</p>`;
    if (/^- \[x\] /i.test(line)) return `<p>☑ ${inlineMarkdown(line.slice(6))}</p>`;
    if (/^- /.test(line)) return `<li>${inlineMarkdown(line.slice(2))}</li>`;
    if (!line.trim() || line.startsWith('<pre>')) return line.startsWith('<pre>') ? line : '';
    return `<p>${inlineMarkdown(line)}</p>`;
  }).join('').replace(/(<li>[\s\S]*?<\/li>)+/g, value => `<ul>${value}</ul>`);
}
function resolveAttachmentLinks(markdown) { return markdown.replace(/\(attachment:([^\)]+)\)/g, (match, attachmentId) => { const attachment = store.workspace.attachments.find(item => item.id === attachmentId); return attachment ? `(${attachment.dataUrl})` : match; }); }
function inlineMarkdown(value) { return value.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img alt="$1" src="$2">').replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>'); }

$$('[data-view]').forEach(item => item.addEventListener('click', () => { currentView = item.dataset.view; currentNotebookId = 'all'; activeNoteId = visibleNotes()[0]?.id || null; renderAll(); }));
$('#newNote').addEventListener('click', createNewNote);
$('#newNotebook').addEventListener('click', () => openNotebookDialog());
$('#workspaceButton').addEventListener('click', () => els.workspaceDialog.showModal());
$('#saveWorkspace').addEventListener('click', event => { event.preventDefault(); store.workspace.name = els.workspaceNameInput.value.trim() || '我的工作台'; store.workspace.path = els.workspacePathInput.value.trim() || '浏览器本地存储'; persist(); els.workspaceDialog.close(); showToast('工作区已保存'); });
$('#openData').addEventListener('click', () => showToast('浏览器模式下，数据保存在本设备的本地存储中'));
els.search.addEventListener('input', renderNotes); els.tagFilter.addEventListener('change', renderNotes); els.favoriteFilter.addEventListener('click', () => { favoriteOnly = !favoriteOnly; renderFilters(); renderNotes(); });
$$('[data-sort]').forEach(button => button.addEventListener('click', () => { currentSort = button.dataset.sort; $$('[data-sort]').forEach(item => item.classList.toggle('active', item === button)); renderNotes(); }));
els.title.addEventListener('input', scheduleSave); els.body.addEventListener('input', handleBodyInput);
$$('[data-mode]').forEach(tab => tab.addEventListener('click', () => { editMode = tab.dataset.mode; renderMode(); }));
$('#toggleFavorite').addEventListener('click', () => { const note = activeNote(); if (!note) return; updateNote(store.workspace, note.id, { isFavorite: !note.isFavorite }); persist(); });
$('#deleteNote').addEventListener('click', () => { const note = selectedNote(); if (!note) return; if (note.deletedAt) permanentlyDeleteNote(store.workspace, note.id); else softDeleteNote(store.workspace, note.id); activeNoteId = null; persist(); showToast(note.deletedAt ? '笔记已永久删除' : '笔记已移入回收站'); });
$('#restoreNote').addEventListener('click', () => { const note = selectedNote(); if (!note?.deletedAt) return; restoreNote(store.workspace, note.id); currentView = 'all'; activeNoteId = note.id; persist(); showToast('笔记已恢复'); });
$('#exportNote').addEventListener('click', () => { const note = activeNote(); if (!note) return; const blob = new Blob([note.body], { type: 'text/markdown;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${note.title || 'note'}.md`; link.click(); URL.revokeObjectURL(url); showToast('笔记已导出'); });
$('#renameNote').addEventListener('click', () => { const note = activeNote(); if (!note) return; const title = window.prompt('输入新的笔记标题', note.title); if (title !== null) { updateNote(store.workspace, note.id, { title }); persist(); } });
$('#moveNote').addEventListener('click', () => { const note = activeNote(); if (!note) return; els.moveNotebook.innerHTML = store.workspace.notebooks.map(book => `<option value="${book.id}" ${book.id === note.notebookId ? 'selected' : ''}>${escapeHtml(book.name)}</option>`).join(''); els.moveDialog.showModal(); });
$('#confirmMove').addEventListener('click', event => { event.preventDefault(); const note = activeNote(); if (!note) return; updateNote(store.workspace, note.id, { notebookId: els.moveNotebook.value }); persist(); els.moveDialog.close(); showToast('笔记已移动'); });
$('#addTag')?.addEventListener('click', () => {});

function openNotebookDialog(notebookId = null) { editingNotebookId = notebookId; const book = store.workspace.notebooks.find(item => item.id === notebookId); els.notebookDialogTitle.textContent = book ? '编辑笔记本' : '新建笔记本'; els.notebookName.value = book?.name || ''; els.notebookParent.innerHTML = '<option value="">无上级</option>' + store.workspace.notebooks.filter(item => item.id !== notebookId).map(item => `<option value="${item.id}" ${item.id === book?.parentId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join(''); els.notebookDialog.showModal(); }
$('#saveNotebook').addEventListener('click', event => { event.preventDefault(); const name = els.notebookName.value.trim(); if (!name) return; if (editingNotebookId) updateNotebook(store.workspace, editingNotebookId, { name, parentId: els.notebookParent.value || null }); else createNotebook(store.workspace, { name, parentId: els.notebookParent.value || null }); persist(); els.notebookDialog.close(); showToast('笔记本已保存'); });

async function addImageFiles(files) { const note = activeNote(); if (!note) return; for (const file of files) { const dataUrl = await readFile(file); const attachment = addAttachment(store.workspace, note.id, { name: file.name, mimeType: file.type, size: file.size, dataUrl }); if (attachment) { els.body.value += `\n\n![${file.name}](attachment:${attachment.id})`; } } persist(); showToast('图片已添加'); }
$('#imageInput').addEventListener('change', async event => { await addImageFiles(event.target.files); event.target.value = ''; });
els.body.addEventListener('paste', async event => { const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/')); if (files.length) { event.preventDefault(); await addImageFiles(files); } });
els.body.addEventListener('dragover', event => event.preventDefault());
els.body.addEventListener('drop', async event => { event.preventDefault(); await addImageFiles([...event.dataTransfer.files].filter(file => file.type.startsWith('image/'))); });
function readFile(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); }); }

$('#exportBackup').addEventListener('click', () => { const bytes = store.exportBackup(); const blob = new Blob([bytes], { type: 'application/zip' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${store.workspace.name || 'shiguang-notebook'}-backup.zip`; link.click(); URL.revokeObjectURL(url); showToast('备份已导出'); });
$('#importBackup').addEventListener('click', () => els.backupInput.click());
els.backupInput.addEventListener('change', async event => { const file = event.target.files[0]; if (!file) return; try { await store.importBackup(file); activeNoteId = store.workspace.notes.find(note => !note.deletedAt)?.id || null; els.workspaceDialog.close(); renderAll(); showToast('备份已恢复'); } catch (error) { showToast(error.message || '备份恢复失败'); } event.target.value = ''; });

$('#markdownImportInput').addEventListener('change', async event => { const files = [...event.target.files]; for (const file of files) { const body = await file.text(); const title = file.name.replace(/\.(markdown?|txt)$/i, ''); const note = createNote(store.workspace, { title, body, notebookId: currentNotebookId === 'all' ? store.workspace.notebooks[0].id : currentNotebookId }); activeNoteId = note.id; } persist(); event.target.value = ''; showToast(`已导入 ${files.length} 篇笔记`); });
window.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); els.search.focus(); } if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveEditor(); } });
$$('[data-wrap]').forEach(button => button.addEventListener('click', () => wrapSelection(button.dataset.wrap, button.dataset.wrap)));
$$('[data-prefix]').forEach(button => button.addEventListener('click', () => insertPrefix(button.dataset.prefix)));
$('[data-link="true"]').addEventListener('click', () => { const url = window.prompt('输入链接地址', 'https://'); if (url) wrapSelection('[', `](${url})`); });
function wrapSelection(before, after) { const start = els.body.selectionStart; const end = els.body.selectionEnd; const selected = els.body.value.slice(start, end) || '文本'; els.body.setRangeText(`${before}${selected}${after}`, start, end, 'select'); els.body.focus(); handleBodyInput(); }
function insertPrefix(prefix) { const start = els.body.selectionStart; const lineStart = els.body.value.lastIndexOf('\n', start - 1) + 1; els.body.setRangeText(prefix, lineStart, lineStart, 'end'); els.body.focus(); handleBodyInput(); }

store.subscribe(() => {});
const firstNote = store.workspace.notes.find(note => !note.deletedAt);
activeNoteId = firstNote?.id || null;
renderAll();


