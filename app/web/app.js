const state = { workspace: null, notebooks: [], notes: [], tags: [], activeId: null, view: 'all', notebookId: 'all', sort: 'updated', favorite: false, mode: 'edit', saveTimer: null, draftTimer: null };
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const ui = { name: $('#workspaceName'), workspaceDialog: $('#workspaceDialog'), workspaceInput: $('#workspaceInput'), pathInput: $('#pathInput'), notebooks: $('#notebooks'), notes: $('#notes'), empty: $('#empty'), search: $('#search'), tag: $('#tagFilter'), title: $('#title'), body: $('#body'), preview: $('#preview'), subtitle: $('#subtitle'), tags: $('#tags'), crumbView: $('#crumbView'), crumbBook: $('#crumbBook'), saveState: $('#saveState'), favorite: $('#favorite'), remove: $('#remove'), restore: $('#restore'), export: $('#export'), attachments: $('#attachments'), toast: $('#toast') };
const api = async (url, options = {}) => { const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options }); if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `请求失败 ${response.status}`); return response.status === 204 ? null : response.json(); };
const note = () => state.notes.find(item => item.id === state.activeId) || null;
const bookName = id => state.notebooks.find(item => item.id === id)?.name || '收件箱';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const formatDate = value => { const date = new Date(value); const today = new Date(); return date.toDateString() === today.toDateString() ? `今天 ${date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}` : date.toLocaleDateString('zh-CN',{month:'short',day:'numeric'}); };
const snippet = (text, query) => { const clean = String(text || '').replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim(); if (!query) return clean.slice(0, 120); const index = clean.toLocaleLowerCase().indexOf(query.toLocaleLowerCase()); return index < 0 ? clean.slice(0, 120) : `${index > 36 ? '…' : ''}${clean.slice(Math.max(0, index - 36), index + 80)}`; };
function showToast(message) { ui.toast.textContent = message; ui.toast.classList.add('show'); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => ui.toast.classList.remove('show'), 2200); }
function setSaveState(text) { ui.saveState.textContent = text; }
function filteredNotes() { const query = ui.search.value.trim().toLocaleLowerCase(); return state.notes.filter(item => { if (state.view === 'trash' ? !item.deletedAt : item.deletedAt) return false; if (state.notebookId !== 'all' && item.notebookId !== state.notebookId) return false; if (state.favorite || state.view === 'favorite') if (!item.isFavorite) return false; if (ui.tag.value !== 'all' && !item.tags.includes(ui.tag.value)) return false; return !query || `${item.title} ${item.body} ${item.tags.join(' ')}`.toLocaleLowerCase().includes(query); }).sort((a,b) => new Date(b[state.sort === 'created' ? 'createdAt' : state.sort === 'opened' ? 'lastOpenedAt' : 'updatedAt']) - new Date(a[state.sort === 'created' ? 'createdAt' : state.sort === 'opened' ? 'lastOpenedAt' : 'updatedAt'])); }
function renderNavigation() { const active = state.view; $$('.nav[data-view]').forEach(item => item.classList.toggle('active', item.dataset.view === active)); $('#allCount').textContent = state.notes.filter(item => !item.deletedAt).length; $('#favoriteCount').textContent = state.notes.filter(item => !item.deletedAt && item.isFavorite).length; $('#trashCount').textContent = state.notes.filter(item => item.deletedAt).length; const roots = state.notebooks.filter(item => !item.parentId); ui.notebooks.innerHTML = roots.map(book => renderBook(book, 0)).join(''); $$('.book').forEach(item => item.addEventListener('click', () => { state.view = 'all'; state.notebookId = item.dataset.id; state.activeId = null; render(); })); }
function renderBook(book, level) { const children = state.notebooks.filter(item => item.parentId === book.id); return `<button class="nav book ${level ? 'child' : ''}" data-id="${book.id}">▣ <span>${escapeHtml(book.name)}</span><em>${state.notes.filter(noteItem => !noteItem.deletedAt && noteItem.notebookId === book.id).length}</em></button>${children.map(child => renderBook(child, level + 1)).join('')}`; }
function renderList() { const items = filteredNotes(); ui.empty.hidden = items.length > 0; ui.notes.innerHTML = items.map(item => `<article class="note ${item.id === state.activeId ? 'selected' : ''}" data-id="${item.id}"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(snippet(item.body, ui.search.value)) || '空白笔记'}</p><div class="meta">${escapeHtml(bookName(item.notebookId))} · ${formatDate(item.updatedAt)}${item.isFavorite ? '<span class="star">★</span>' : ''}</div></article>`).join(''); $$('.note').forEach(item => item.addEventListener('click', () => selectNote(item.dataset.id))); }
function renderFilters() { const tags = [...new Set(state.tags.map(item => item.name))].sort((a,b) => a.localeCompare(b,'zh')); const current = ui.tag.value; ui.tag.innerHTML = '<option value="all">所有标签</option>' + tags.map(tag => `<option value="${escapeHtml(tag)}"># ${escapeHtml(tag)}</option>`).join(''); ui.tag.value = tags.includes(current) ? current : 'all'; $('#favoriteFilter').classList.toggle('active', state.favorite); const titles = { all:['ALL NOTES','全部笔记'], favorite:['FAVORITES','我的收藏'], recent:['RECENT','最近使用'], trash:['TRASH','回收站'] }; [$('#eyebrow').textContent, $('#viewTitle').textContent] = titles[state.view]; }
function markdownHtml(markdown) { const escaped = escapeHtml(markdown); return escaped.split('\n').map(line => { if (line.startsWith('### ')) return `<h3>${inline(line.slice(4))}</h3>`; if (line.startsWith('## ')) return `<h2>${inline(line.slice(3))}</h2>`; if (line.startsWith('# ')) return `<h1>${inline(line.slice(2))}</h1>`; if (line.startsWith('> ')) return `<blockquote>${inline(line.slice(2))}</blockquote>`; if (/^- \[ \] /.test(line)) return `<p>☐ ${inline(line.slice(6))}</p>`; if (/^- /.test(line)) return `<li>${inline(line.slice(2))}</li>`; if (!line.trim()) return ''; return `<p>${inline(line)}</p>`; }).join('').replace(/(<li>[\s\S]*?<\/li>)+/g, value => `<ul>${value}</ul>`); }
function inline(value) { return value.replace(/!\[([^\]]*)\]\((\/api\/attachments\/[^)]+)\)/g,'<img src="$2" alt="$1" loading="lazy">').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*]+)\*/g,'<em>$1</em>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,'<a href="$2" target="_blank" rel="noreferrer">$1</a>'); }
function renderEditor() { const item = note(); const disabled = !item || Boolean(item.deletedAt); ui.title.disabled = disabled; ui.body.disabled = disabled; $$('.actions button').forEach(button => { button.disabled = !item || (Boolean(item?.deletedAt) && !['restore','remove'].includes(button.id)); }); ui.restore.hidden = !item?.deletedAt; ui.export.hidden = !item || Boolean(item.deletedAt); ui.remove.textContent = item?.deletedAt ? '永久删除' : '移入回收站'; if (!item) { ui.title.value = ''; ui.body.value = ''; ui.preview.innerHTML = '<p>从左侧选择一篇笔记，或点击 + 新建笔记。</p>'; ui.subtitle.textContent = '选择一篇笔记开始编辑'; ui.tags.innerHTML = ''; ui.attachments.hidden = true; return; } ui.title.value = item.title; ui.body.value = item.body; ui.subtitle.textContent = `最后编辑于 ${formatDate(item.updatedAt)} · ${Math.max(1, Math.ceil(item.body.length / 450))} 分钟阅读`; ui.crumbBook.textContent = bookName(item.notebookId); ui.favorite.textContent = item.isFavorite ? '★ 已收藏' : '☆ 收藏'; ui.tags.innerHTML = item.tags.map(tag => `<button class="tag" data-tag="${escapeHtml(tag)}"># ${escapeHtml(tag)} ×</button>`).join('') + '<button class="tag" id="addTag">＋ 添加标签</button>'; $('#addTag').onclick = async () => { const value = prompt('输入标签名称'); if (value?.trim()) await save({ tags:[...item.tags, value] }); }; $$('[data-tag]').forEach(button => button.onclick = () => save({ tags:item.tags.filter(tag => tag !== button.dataset.tag) })); ui.body.hidden = state.mode === 'preview'; ui.preview.hidden = state.mode !== 'preview'; if (state.mode === 'preview') ui.preview.innerHTML = markdownHtml(item.body); }
function render() { renderNavigation(); renderFilters(); renderList(); renderEditor(); }
async function load() { const data = await api('/api/bootstrap'); state.workspace = data.workspace; state.notebooks = data.notebooks; state.notes = [...data.notes, ...(data.trash || [])]; state.tags = data.tags; ui.name.textContent = state.workspace.name; ui.workspaceInput.value = state.workspace.name; ui.pathInput.value = state.workspace.path; state.activeId = state.notes.find(item => !item.deletedAt)?.id || null; render(); }
async function selectNote(id) { state.activeId = id; const item = state.notes.find(noteItem => noteItem.id === id); if (item && !item.deletedAt) { const opened = await api(`/api/notes/${id}/open`, { method:'POST', body:'{}' }); Object.assign(item, opened); const draft = await api(`/api/drafts/${id}`); if (draft.savedAt && new Date(draft.savedAt) > new Date(item.updatedAt) && confirm('发现一份更新的草稿，是否恢复？')) { item.body = draft.content; render(); scheduleSave(); return; } } render(); }
async function save(patch = {}) { const item = note(); if (!item || item.deletedAt) return; setSaveState('保存中…'); const updated = await api(`/api/notes/${item.id}`, { method:'POST', body: JSON.stringify({ title: patch.title ?? ui.title.value, body: patch.body ?? ui.body.value, tags: patch.tags ?? item.tags, isFavorite: patch.isFavorite ?? item.isFavorite, notebookId: patch.notebookId ?? item.notebookId }) }); Object.assign(item, updated); setSaveState('已保存'); render(); }
function scheduleSave() { clearTimeout(state.saveTimer); clearTimeout(state.draftTimer); setSaveState('自动保存中…'); state.draftTimer = setTimeout(async () => { const item = note(); if (item) await api('/api/drafts', { method:'POST', body:JSON.stringify({ noteId:item.id, content:ui.body.value }) }); setSaveState('草稿已保存'); }, 450); state.saveTimer = setTimeout(() => save(), 1200); }
async function createNote() { const item = await api('/api/notes', { method:'POST', body:JSON.stringify({ title:'未命名笔记', body:'', notebookId:state.notebookId === 'all' ? undefined : state.notebookId }) }); state.notes.unshift(item); state.activeId = item.id; state.view = 'all'; render(); ui.title.focus(); }
async function removeNote() { const item = note(); if (!item) return; if (item.deletedAt) { await api(`/api/notes/${item.id}/permanent`, { method:'POST', body:'{}' }); state.notes = state.notes.filter(noteItem => noteItem.id !== item.id); } else { const updated = await api(`/api/notes/${item.id}/delete`, { method:'POST', body:'{}' }); Object.assign(item, updated); } state.activeId = null; render(); showToast(item.deletedAt ? '笔记已永久删除' : '笔记已移入回收站'); }
$$('[data-view]').forEach(button => button.onclick = () => { state.view = button.dataset.view; state.notebookId = 'all'; state.activeId = filteredNotes()[0]?.id || null; render(); });
$$('[data-sort]').forEach(button => button.onclick = () => { state.sort = button.dataset.sort; $$('[data-sort]').forEach(item => item.classList.toggle('active', item === button)); renderList(); });
$('#newNote').onclick = createNote; $('#newNotebook').onclick = async () => { const name = prompt('笔记本名称'); if (!name?.trim()) return; await api('/api/notebooks', { method:'POST', body:JSON.stringify({ name }) }); await load(); showToast('笔记本已创建'); }; $('#favoriteFilter').onclick = () => { state.favorite = !state.favorite; renderFilters(); renderList(); }; ui.search.oninput = renderList; ui.tag.onchange = renderList;
ui.title.oninput = scheduleSave; ui.body.oninput = scheduleSave; $('#favorite').onclick = () => { const item = note(); if (item) save({ isFavorite:!item.isFavorite }); }; $('#remove').onclick = removeNote; $('#restore').onclick = async () => { const item = note(); if (!item) return; const updated = await api(`/api/notes/${item.id}/restore`, { method:'POST', body:'{}' }); Object.assign(item, updated); state.view = 'all'; render(); showToast('笔记已恢复'); }; $('#export').onclick = () => { const item = note(); if (!item) return; const blob = new Blob([item.body], {type:'text/markdown'}); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${item.title}.md`; link.click(); };
$$('[data-mode]').forEach(tab => tab.onclick = () => { state.mode = tab.dataset.mode; $$('.tab').forEach(item => item.classList.toggle('active', item === tab)); renderEditor(); });
$$('.toolbar button').forEach(button => button.addEventListener('mousedown', event => event.preventDefault()));
$$('[data-wrap]').forEach(button => button.onclick = () => wrap(button.dataset.wrap, button.dataset.wrap));
$$('[data-prefix]').forEach(button => button.onclick = () => prefix(button.dataset.prefix));
function wrap(before, after) {
  const start = ui.body.selectionStart;
  const end = ui.body.selectionEnd;
  const lineStart = ui.body.value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextLineBreak = ui.body.value.indexOf('\n', end);
  const lineEnd = nextLineBreak === -1 ? ui.body.value.length : nextLineBreak;
  const block = ui.body.value.slice(lineStart, lineEnd);
  const selected = ui.body.value.slice(start, end) || '文本';
  const isMultiLine = block.includes('\n');
  if (isMultiLine) {
    const lines = block.split('\n');
    const contentLines = lines.filter(line => line.trim());
    const shouldRemove = contentLines.length > 0 && contentLines.every(line => line.trim().startsWith(before) && line.trim().endsWith(after));
    const transformed = lines.map(line => {
      if (!line.trim()) return line;
      const leftPadding = line.match(/^\s*/)[0];
      const content = line.slice(leftPadding.length);
      if (shouldRemove && content.startsWith(before) && content.endsWith(after)) {
        return `${leftPadding}${content.slice(before.length, -after.length)}`;
      }
      return `${leftPadding}${before}${content}${after}`;
    }).join('\n');
    ui.body.setRangeText(transformed, lineStart, lineEnd, 'select');
  } else {
    const selectedHasMarkers = selected.length >= before.length + after.length && selected.startsWith(before) && selected.endsWith(after);
    const hasBefore = start >= before.length && ui.body.value.slice(start - before.length, start) === before;
    const hasAfter = ui.body.value.slice(end, end + after.length) === after;
    if (selectedHasMarkers) {
      ui.body.setRangeText(selected.slice(before.length, -after.length), start, end, 'select');
    } else if (hasBefore && hasAfter) {
      ui.body.setRangeText(selected, start - before.length, end + after.length, 'select');
    } else {
      ui.body.setRangeText(`${before}${selected}${after}`, start, end, 'select');
    }
  }
  ui.body.focus();
  scheduleSave();
}
function prefix(value) {
  const start = ui.body.selectionStart;
  const end = ui.body.selectionEnd;
  const lineStart = ui.body.value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextLineBreak = ui.body.value.indexOf('\n', end);
  const lineEnd = nextLineBreak === -1 ? ui.body.value.length : nextLineBreak;
  const selectedLines = ui.body.value.slice(lineStart, lineEnd).split('\n');
  const contentLines = selectedLines.filter(line => line.trim());
  const shouldRemove = contentLines.length > 0 && contentLines.every(line => line.startsWith(value));
  const transformed = selectedLines.map(line => {
    if (!line.trim()) return line;
    return shouldRemove && line.startsWith(value) ? line.slice(value.length) : line.startsWith(value) ? line : `${value}${line}`;
  }).join('\n');
  ui.body.setRangeText(transformed, lineStart, lineEnd, start === end ? 'end' : 'select');
  ui.body.focus();
  scheduleSave();
}
$('#workspaceButton').onclick = () => ui.workspaceDialog.showModal(); $('#saveWorkspace').onclick = async event => { event.preventDefault(); const data = await api('/api/workspace/open', { method:'POST', body:JSON.stringify({ name:ui.workspaceInput.value, path:ui.pathInput.value }) }); state.workspace = data.workspace; state.notebooks = data.notebooks; state.notes = [...data.notes, ...(data.trash || [])]; state.tags = data.tags; render(); ui.workspaceDialog.close(); ui.name.textContent = state.workspace.name; showToast('工作区已打开'); }; $('#openData').onclick = () => showToast(`数据目录：${state.workspace?.path || ''}`);
$('#backup').onclick = () => { const link = document.createElement('a'); link.href = '/api/backup'; link.download = 'shiguang-backup.zip'; link.click(); showToast('备份已导出'); }; $('#restoreBackup').onclick = () => $('#backupInput').click(); $('#backupInput').onchange = async event => { const file = event.target.files[0]; if (!file) return; const reader = new FileReader(); reader.onload = async () => { const bytes = new Uint8Array(reader.result); let binary=''; bytes.forEach(byte => binary += String.fromCharCode(byte)); await api('/api/restore', { method:'POST', body:JSON.stringify({data:btoa(binary)}) }); await load(); ui.workspaceDialog.close(); showToast('备份已恢复'); }; reader.readAsArrayBuffer(file); };
function readTextFile(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => { let content = String(reader.result || ''); if (content.charCodeAt(0) === 0xfeff) content = content.slice(1); resolve(content); }; reader.onerror = () => reject(reader.error || new Error('无法读取文本文件')); reader.readAsText(file, 'utf-8'); }); }
$('#importFiles').onclick = () => $('#filesInput').click(); $('#filesInput').onchange = async event => { try { let importedId = null; for (const file of event.target.files) { const imported = await api('/api/import', { method:'POST', body:JSON.stringify({ name:file.name, content:await readTextFile(file), notebookId:state.notebookId === 'all' ? null : state.notebookId }) }); importedId = imported.id; } await load(); if (importedId) { state.activeId = importedId; render(); } showToast('文件已导入'); } catch (error) { showToast(error.message || '文件导入失败'); } finally { event.target.value = ''; } };
$('#move').onclick = () => { const item = note(); if (!item) return; const select = $('#moveSelect'); select.innerHTML = state.notebooks.map(book => `<option value="${book.id}" ${book.id === item.notebookId ? 'selected' : ''}>${escapeHtml(book.name)}</option>`).join(''); $('#moveDialog').showModal(); }; $('#confirmMove').onclick = async event => { event.preventDefault(); const item = note(); if (!item) return; await save({ notebookId:$('#moveSelect').value }); $('#moveDialog').close(); showToast('笔记已移动'); };
$('#addImage').onclick = () => $('#imageInput').click(); $('#imageInput').onchange = async event => { const item = note(); if (!item) return; for (const file of event.target.files) { const reader = new FileReader(); reader.onload = async () => { const attachment = await api('/api/attachments', { method:'POST', body:JSON.stringify({ noteId:item.id, name:file.name, mimeType:file.type, dataUrl:reader.result }) }); ui.body.value += `\n\n![${file.name}](/api/attachments/${attachment.id})`; scheduleSave(); }; reader.readAsDataURL(file); } };
window.onkeydown = event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); ui.search.focus(); } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); } };
load().catch(error => showToast(error.message));
