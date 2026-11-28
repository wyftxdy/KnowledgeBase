import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from server import AppError, Workspace


class ReliabilityTests(unittest.TestCase):
    def test_corrupt_backup_does_not_replace_existing_workspace(self):
        with tempfile.TemporaryDirectory() as directory:
            workspace = Workspace(Path(directory) / "library")
            note = workspace.create_note({"title": "原有内容", "body": "不能被覆盖"})
            payload = workspace.backup()[:-24]
            try:
                with self.assertRaises((AppError, zipfile.BadZipFile)):
                    workspace.restore_backup(payload)
                self.assertEqual(workspace.list_notes()[0]["id"], note["id"])
                self.assertEqual(workspace.list_notes()[0]["body"], "不能被覆盖")
            finally:
                workspace.db.close()

    def test_failed_atomic_write_keeps_previous_markdown(self):
        with tempfile.TemporaryDirectory() as directory:
            workspace = Workspace(Path(directory) / "library")
            note = workspace.create_note({"title": "稳定内容", "body": "旧正文"})
            note_path = workspace.root / "notes" / f"{note['id']}.md"
            with patch.object(workspace, "_write_atomic", side_effect=OSError("模拟磁盘写入失败")):
                with self.assertRaises(OSError):
                    workspace.update_note(note["id"], {"title": "新标题", "body": "新正文"})
            self.assertEqual(note_path.read_text(encoding="utf-8"), "旧正文")
            self.assertEqual(workspace.list_notes()[0]["title"], "稳定内容")
            workspace.db.close()

    def test_two_open_connections_read_the_same_workspace(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "library"
            first = Workspace(root)
            second = Workspace(root)
            first.create_note({"title": "共享库", "body": "可重复打开"})
            self.assertEqual(second.list_notes()[0]["title"], "共享库")
            first.db.close()
            second.db.close()


if __name__ == "__main__":
    unittest.main()
