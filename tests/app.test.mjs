import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace, createNote, createNotebook, updateNote, searchNotes, softDeleteNote, restoreNote, saveDraft, getRecoverableDraft, addAttachment, createBackupBytes, restoreBackupBytes } from '../demo/core.js';

class MemoryStorage {
  #values = new Map();
  getItem(key) { return this.#values.get(key) ?? null; }
  setItem(key, value) { this.#values.set(key, value); }
}

test('workspace and note CRUD keep local metadata consistent', () => {
  const workspace = createWorkspace({ name: '测试工作台', path: 'D:/Notes' });
  const book = createNotebook(workspace, { name: '项目', parentId: workspace.notebooks[0].id });
  const note = createNote(workspace, { title: '中文搜索', body: '# 计划\n准备发布版本', notebookId: book.id });
  updateNote(workspace, note.id, { tags: ['产品', '版本'], isFavorite: true });
  assert.equal(workspace.notes[0].notebookId, book.id);
  assert.equal(workspace.notes[0].isFavorite, true);
  assert.deepEqual(searchNotes(workspace, { query: '发布', notebookId: book.id }).map(item => item.id), [note.id]);
  assert.deepEqual(searchNotes(workspace, { tag: '产品', favorite: true }).map(item => item.id), [note.id]);
});

test('soft delete, restore and draft recovery preserve note content', () => {
  const workspace = createWorkspace();
  const note = createNote(workspace, { title: '恢复测试', body: '原始内容' });
  assert.equal(softDeleteNote(workspace, note.id), true);
  assert.equal(searchNotes(workspace).length, 0);
  assert.equal(restoreNote(workspace, note.id), true);
  note.updatedAt = new Date(Date.now() - 5000).toISOString();
  saveDraft(workspace, note.id, '更新中的草稿');
  assert.equal(getRecoverableDraft(workspace, note.id).content, '更新中的草稿');
});

test('backup uses a portable zip and restores attachments', async () => {
  const workspace = createWorkspace();
  const note = createNote(workspace, { title: '备份笔记', body: '内容' });
  addAttachment(workspace, note.id, { name: 'photo.png', mimeType: 'image/png', size: 4, dataUrl: 'data:image/png;base64,AAAA' });
  const bytes = createBackupBytes(workspace);
  assert.equal(bytes[0], 0x50);
  const restored = await restoreBackupBytes(bytes);
  assert.equal(restored.notes[0].title, '备份笔记');
  assert.equal(restored.attachments[0].name, 'photo.png');
});

test('NotebookStore persists through local storage', async () => {
  const { NotebookStore } = await import('../demo/core.js');
  const storage = new MemoryStorage();
  const first = new NotebookStore(storage);
  createNote(first.workspace, { title: '持久化' });
  first.persist();
  const second = new NotebookStore(storage);
  assert.equal(second.workspace.notes[0].title, '持久化');
});
