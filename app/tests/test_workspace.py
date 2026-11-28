import io
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Workspace

class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.workspace = Workspace(Path(self.temp.name) / "library")
    def tearDown(self):
        self.workspace.db.close()
        self.temp.cleanup()
    def test_workspace_initializes_manifest_sqlite_and_inbox(self):
        info = self.workspace.bootstrap()
        self.assertEqual(info["workspace"]["name"], "我的工作台")
        self.assertEqual(info["notebooks"][0]["name"], "收件箱")
        self.assertTrue((self.workspace.root / "manifest.json").exists())
        self.assertTrue((self.workspace.root / "index.sqlite").exists())
    def test_note_is_saved_to_markdown_and_searchable(self):
        book_id = self.workspace.bootstrap()["notebooks"][0]["id"]
        note = self.workspace.create_note({"title": "中文搜索", "body": "发布版本前整理用户访谈", "notebookId": book_id})
        self.assertEqual((self.workspace.root / "notes" / f"{note['id']}.md").read_text(encoding="utf-8"), "发布版本前整理用户访谈")
        self.assertEqual(self.workspace.search({"q": "用户访谈"})[0]["id"], note["id"])
        updated = self.workspace.update_note(note["id"], {"title": "新标题", "body": "新的正文", "tags": ["产品"], "isFavorite": True})
        self.assertTrue(updated["isFavorite"])
        self.assertEqual(self.workspace.search({"tag": "产品", "favorite": "1"})[0]["title"], "新标题")
    def test_soft_delete_restore_and_draft(self):
        note = self.workspace.create_note({"title": "恢复", "body": "正文"})
        self.workspace.save_draft(note["id"], "未完成草稿")
        self.assertTrue((self.workspace.root / "drafts" / f"{note['id']}.draft").exists())
        self.workspace.soft_delete(note["id"])
        self.assertEqual(len(self.workspace.list_notes()), 0)
        self.assertEqual(len(self.workspace.list_notes(include_deleted=True)), 1)
        self.workspace.restore(note["id"])
        self.assertEqual(len(self.workspace.list_notes()), 1)
    def test_opening_another_workspace_does_not_mix_notes(self):
        first_note = self.workspace.create_note({"title": "第一库", "body": "A"})
        other = Workspace(Path(self.temp.name) / "other")
        other_note = other.create_note({"title": "第二库", "body": "B"})
        self.assertEqual([item["id"] for item in self.workspace.list_notes()], [first_note["id"]])
        self.assertEqual([item["id"] for item in other.list_notes()], [other_note["id"]])
        other.db.close()

    def test_backup_can_be_restored_to_new_workspace(self):
        note = self.workspace.create_note({"title": "备份", "body": "内容"})
        payload = self.workspace.backup()
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            self.assertIn("manifest.json", archive.namelist())
            self.assertIn("index.sqlite", archive.namelist())
        other = Workspace(Path(self.temp.name) / "other")
        other.restore_backup(payload)
        self.assertEqual(other.list_notes()[0]["title"], "备份")
        other.db.close()

if __name__ == "__main__": unittest.main()
