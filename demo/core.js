const STORAGE_KEY = 'shiguang.notebook.workspace.v1';
const RECENT_KEY = 'shiguang.notebook.recent-workspaces.v1';
const BACKUP_VERSION = 1;

export const now = () => new Date().toISOString();
export const id = (prefix = 'id') => {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${prefix}_${uuid || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`}`;
};

const clone = value => JSON.parse(JSON.stringify(value));
const normalize = value => String(value ?? '').trim().toLocaleLowerCase();

export function createWorkspace({ name = '我的工作台', path = '浏览器本地存储' } = {}) {
  const timestamp = now();
  const inbox = { id: id('book'), parentId: null, name: '收件箱', sortOrder: 0, createdAt: timestamp, updatedAt: timestamp };
  return {
    schemaVersion: 1,
    id: id('workspace'),
    name,
    path,
    createdAt: timestamp,
    updatedAt: timestamp,
    notebooks: [inbox],
    notes: [],
    tags: [],
    attachments: [],
    drafts: []
  };
}

export function createNote(workspace, { title = '未命名笔记', body = '', notebookId } = {}) {
  const timestamp = now();
  const note = {
    id: id('note'),
    notebookId: notebookId || workspace.notebooks[0]?.id || null,
    title: title.trim() || '未命名笔记',
    body,
    tags: [],
    isFavorite: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: timestamp,
    deletedAt: null
  };
  workspace.notes.unshift(note);
  touch(workspace);
  return note;
}

export function touch(workspace) {
  workspace.updatedAt = now();
}

export function updateNote(workspace, noteId, patch = {}) {
  const note = workspace.notes.find(item => item.id === noteId);
  if (!note || note.deletedAt) return null;
  if (patch.title !== undefined) note.title = String(patch.title).trim() || '未命名笔记';
  if (patch.body !== undefined) note.body = String(patch.body);
  if (patch.notebookId !== undefined) note.notebookId = patch.notebookId;
  if (patch.tags !== undefined) note.tags = [...new Set(patch.tags.filter(Boolean))];
  if (patch.isFavorite !== undefined) note.isFavorite = Boolean(patch.isFavorite);
  note.updatedAt = now();
  touch(workspace);
  return note;
}

export function openNote(workspace, noteId) {
  const note = workspace.notes.find(item => item.id === noteId && !item.deletedAt);
  if (!note) return null;
  note.lastOpenedAt = now();
  return note;
}

export function createNotebook(workspace, { name = '新建笔记本', parentId = null } = {}) {
  const timestamp = now();
  const notebook = { id: id('book'), parentId: parentId || null, name: name.trim() || '新建笔记本', sortOrder: workspace.notebooks.length, createdAt: timestamp, updatedAt: timestamp };
  workspace.notebooks.push(notebook);
  touch(workspace);
  return notebook;
}

export function updateNotebook(workspace, notebookId, patch = {}) {
  const notebook = workspace.notebooks.find(item => item.id === notebookId);
  if (!notebook || notebook.name === '收件箱' && patch.name === '') return null;
  if (patch.name !== undefined) notebook.name = String(patch.name).trim() || notebook.name;
  if (patch.parentId !== undefined && patch.parentId !== notebookId) notebook.parentId = patch.parentId || null;
  notebook.updatedAt = now();
  touch(workspace);
  return notebook;
}

export function deleteNotebook(workspace, notebookId) {
  const notebook = workspace.notebooks.find(item => item.id === notebookId);
  if (!notebook || notebook.name === '收件箱') return false;
  const inbox = workspace.notebooks.find(item => item.name === '收件箱');
  workspace.notes.forEach(note => {
    if (note.notebookId === notebookId) note.notebookId = inbox?.id || null;
  });
  workspace.notebooks = workspace.notebooks.filter(item => item.id !== notebookId);
  workspace.notebooks.forEach(item => { if (item.parentId === notebookId) item.parentId = null; });
  touch(workspace);
  return true;
}

export function addTag(workspace, name) {
  const clean = String(name).trim();
  if (!clean) return null;
  const existing = workspace.tags.find(tag => normalize(tag.name) === normalize(clean));
  if (existing) return existing;
  const tag = { id: id('tag'), name: clean, createdAt: now() };
  workspace.tags.push(tag);
  touch(workspace);
  return tag;
}

export function setNoteTags(workspace, noteId, names) {
  const tagNames = [...new Set(names.map(name => String(name).trim()).filter(Boolean))];
  tagNames.forEach(name => addTag(workspace, name));
  return updateNote(workspace, noteId, { tags: tagNames });
}

export function softDeleteNote(workspace, noteId) {
  const note = workspace.notes.find(item => item.id === noteId && !item.deletedAt);
  if (!note) return false;
  note.deletedAt = now();
  touch(workspace);
  return true;
}

export function restoreNote(workspace, noteId) {
  const note = workspace.notes.find(item => item.id === noteId && item.deletedAt);
  if (!note) return false;
  note.deletedAt = null;
  note.updatedAt = now();
  touch(workspace);
  return true;
}

export function permanentlyDeleteNote(workspace, noteId) {
  const existed = workspace.notes.some(item => item.id === noteId);
  if (!existed) return false;
  workspace.notes = workspace.notes.filter(item => item.id !== noteId);
  workspace.attachments = workspace.attachments.filter(item => item.noteId !== noteId);
  workspace.drafts = workspace.drafts.filter(item => item.noteId !== noteId);
  touch(workspace);
  return true;
}

export function saveDraft(workspace, noteId, content) {
  const note = workspace.notes.find(item => item.id === noteId);
  if (!note) return null;
  const draft = { noteId, content: String(content), savedAt: now(), sourceUpdatedAt: note.updatedAt };
  const index = workspace.drafts.findIndex(item => item.noteId === noteId);
  if (index >= 0) workspace.drafts[index] = draft;
  else workspace.drafts.push(draft);
  touch(workspace);
  return draft;
}

export function getRecoverableDraft(workspace, noteId) {
  const note = workspace.notes.find(item => item.id === noteId);
  const draft = workspace.drafts.find(item => item.noteId === noteId);
  if (!note || !draft) return null;
  return new Date(draft.savedAt) > new Date(note.updatedAt) ? draft : null;
}

export function clearDraft(workspace, noteId) {
  workspace.drafts = workspace.drafts.filter(item => item.noteId !== noteId);
  touch(workspace);
}

export function searchNotes(workspace, { query = '', notebookId = 'all', tag = 'all', favorite = false, sort = 'updated', includeTrash = false } = {}) {
  const needle = normalize(query);
  const result = workspace.notes.filter(note => {
    if (!includeTrash && note.deletedAt) return false;
    if (includeTrash && !note.deletedAt) return false;
    if (notebookId !== 'all' && note.notebookId !== notebookId) return false;
    if (tag !== 'all' && !note.tags.some(value => normalize(value) === normalize(tag))) return false;
    if (favorite && !note.isFavorite) return false;
    if (needle && !normalize(`${note.title} ${note.body} ${note.tags.join(' ')}`).includes(needle)) return false;
    return true;
  });
  return result.sort((a, b) => {
    const aValue = new Date(a[sort === 'created' ? 'createdAt' : sort === 'opened' ? 'lastOpenedAt' : 'updatedAt']).getTime();
    const bValue = new Date(b[sort === 'created' ? 'createdAt' : sort === 'opened' ? 'lastOpenedAt' : 'updatedAt']).getTime();
    return bValue - aValue;
  });
}

export function makeSnippet(note, query = '') {
  const text = note.body.replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!query) return text.slice(0, 130);
  const index = normalize(text).indexOf(normalize(query));
  if (index < 0) return text.slice(0, 130);
  const start = Math.max(0, index - 42);
  return `${start ? '…' : ''}${text.slice(start, start + 110)}${start + 110 < text.length ? '…' : ''}`;
}

export function addAttachment(workspace, noteId, file) {
  if (!file?.dataUrl || !workspace.notes.some(note => note.id === noteId)) return null;
  const attachment = { id: id('attachment'), noteId, name: file.name || 'image', mimeType: file.mimeType || 'application/octet-stream', size: file.size || 0, dataUrl: file.dataUrl, createdAt: now() };
  workspace.attachments.push(attachment);
  touch(workspace);
  return attachment;
}

export function removeAttachment(workspace, attachmentId) {
  const before = workspace.attachments.length;
  workspace.attachments = workspace.attachments.filter(item => item.id !== attachmentId);
  if (workspace.attachments.length !== before) touch(workspace);
  return workspace.attachments.length !== before;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const u16 = (value) => new Uint8Array([value & 255, (value >>> 8) & 255]);
const u32 = (value) => new Uint8Array([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]);
const concat = arrays => { const result = new Uint8Array(arrays.reduce((sum, value) => sum + value.length, 0)); let offset = 0; arrays.forEach(value => { result.set(value, offset); offset += value.length; }); return result; };

export function createBackupBytes(workspace) {
  const payload = clone(workspace);
  const files = [
    ['manifest.json', JSON.stringify({ format: 'shiguang-notebook', version: BACKUP_VERSION, workspaceId: workspace.id, createdAt: now() })],
    ['workspace.json', JSON.stringify(payload)]
  ];
  const localFiles = [];
  for (const [name, text] of files) localFiles.push({ name, bytes: encoder.encode(text) });
  const attachmentFiles = (workspace.attachments || []).map(item => ({ name: `attachments/${item.id}.json`, bytes: encoder.encode(JSON.stringify(item)) }));
  return createStoredZip([...localFiles, ...attachmentFiles]);
}

function createStoredZip(files) {
  const parts = []; const central = []; let offset = 0;
  files.forEach(file => {
    const name = encoder.encode(file.name); const crc = crc32(file.bytes);
    const local = concat([u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(file.bytes.length), u32(file.bytes.length), u16(name.length), u16(0), name, file.bytes]);
    parts.push(local);
    central.push(concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(file.bytes.length), u32(file.bytes.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
    offset += local.length;
  });
  const centralBytes = concat(central);
  return concat([...parts, centralBytes, u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(centralBytes.length), u32(offset), u16(0)]);
}

function readU16(bytes, offset) { return bytes[offset] | bytes[offset + 1] << 8; }
function readU32(bytes, offset) { return (bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16 | bytes[offset + 3] << 24) >>> 0; }

export async function restoreBackupBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
  const decoder = new TextDecoder(); const files = {};
  let offset = 0;
  while (offset + 4 <= bytes.length && readU32(bytes, offset) === 0x04034b50) {
    const method = readU16(bytes, offset + 8); const compressedSize = readU32(bytes, offset + 18); const nameLength = readU16(bytes, offset + 26); const extraLength = readU16(bytes, offset + 28);
    if (method !== 0) throw new Error('仅支持本应用生成的未压缩备份包');
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    files[name] = bytes.slice(start, start + compressedSize);
    offset = start + compressedSize;
  }
  if (!files['manifest.json'] || !files['workspace.json']) throw new Error('备份包缺少必要文件');
  const manifest = JSON.parse(decoder.decode(files['manifest.json']));
  if (manifest.format !== 'shiguang-notebook' || manifest.version !== BACKUP_VERSION) throw new Error('不支持的备份格式');
  const workspace = JSON.parse(decoder.decode(files['workspace.json']));
  validateWorkspace(workspace);
  return workspace;
}

function validateWorkspace(workspace) {
  if (!workspace || workspace.schemaVersion !== 1 || !Array.isArray(workspace.notebooks) || !Array.isArray(workspace.notes)) throw new Error('工作区数据损坏');
}

export class NotebookStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.workspace = this.load() || createWorkspace();
    this.listeners = new Set();
  }
  load() { try { const raw = this.storage?.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } }
  persist() { this.workspace.updatedAt = now(); this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.workspace)); this.listeners.forEach(listener => listener(this.workspace)); }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  replaceWorkspace(workspace) { validateWorkspace(workspace); this.workspace = workspace; this.persist(); }
  reset() { this.workspace = createWorkspace(); this.persist(); }
  exportBackup() { return createBackupBytes(this.workspace); }
  async importBackup(input) { this.replaceWorkspace(await restoreBackupBytes(input)); return this.workspace; }
}

export { STORAGE_KEY, RECENT_KEY };
