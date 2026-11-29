#!/usr/bin/env python3
"""Local-first notebook server.

The process owns the workspace boundary. The browser UI never writes arbitrary files.
Run with `python app/server.py --workspace .local-workspace`.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import mimetypes
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import uuid
import zipfile
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

APP_VERSION = "0.1.0"
FORMAT_VERSION = 1


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


def safe_title(value: str) -> str:
    value = str(value or "").strip()
    return value or "未命名笔记"


class AppError(Exception):
    status = HTTPStatus.BAD_REQUEST


class NotFound(AppError):
    status = HTTPStatus.NOT_FOUND


class Workspace:
    def __init__(self, root: Path):
        self.root = root.expanduser().resolve()
        self.notes_dir = self.root / "notes"
        self.attachments_dir = self.root / "attachments"
        self.drafts_dir = self.root / "drafts"
        self.trash_dir = self.root / "trash"
        for directory in (self.root, self.notes_dir, self.attachments_dir, self.drafts_dir, self.trash_dir):
            directory.mkdir(parents=True, exist_ok=True)
        self.manifest_path = self.root / "manifest.json"
        self.db_path = self.root / "index.sqlite"
        self._lock = threading.RLock()
        self.db = sqlite3.connect(self.db_path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self._migrate()
        self._ensure_manifest()

    def _migrate(self) -> None:
        migration = Path(__file__).parent / "migrations" / "001_init.sql"
        self.db.executescript(migration.read_text(encoding="utf-8"))
        workspace = self.db.execute("SELECT id FROM workspaces LIMIT 1").fetchone()
        if workspace is None:
            timestamp = utc_now()
            self.db.execute(
                "INSERT INTO workspaces(id, path, name, created_at, last_opened_at) VALUES (?, ?, ?, ?, ?)",
                (new_id("workspace"), str(self.root), "我的工作台", timestamp, timestamp),
            )
        inbox = self.db.execute("SELECT id FROM notebooks WHERE name = '收件箱' AND deleted_at IS NULL LIMIT 1").fetchone()
        if inbox is None:
            timestamp = utc_now()
            self.db.execute(
                "INSERT INTO notebooks(id, parent_id, name, sort_order, created_at, updated_at) VALUES (?, NULL, ?, 0, ?, ?)",
                (new_id("book"), "收件箱", timestamp, timestamp),
            )
        notebook_count = self.db.execute("SELECT COUNT(*) FROM notebooks WHERE deleted_at IS NULL").fetchone()[0]
        if notebook_count == 1:
            timestamp = utc_now()
            for sort_order, name in enumerate(("工作项目", "阅读摘录", "生活记录"), start=1):
                self.db.execute(
                    "INSERT INTO notebooks(id, parent_id, name, sort_order, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, ?)",
                    (new_id("book"), name, sort_order, timestamp, timestamp),
                )
        self.db.commit()

    def _ensure_manifest(self) -> None:
        if not self.manifest_path.exists():
            self.manifest_path.write_text(
                json.dumps({"format": "shiguang-notebook", "version": FORMAT_VERSION, "appVersion": APP_VERSION, "createdAt": utc_now()}, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

    def workspace_info(self) -> dict:
        row = self.db.execute("SELECT id, name, path, created_at, last_opened_at FROM workspaces LIMIT 1").fetchone()
        return {"id": row[0], "name": row[1], "path": row[2], "createdAt": row[3], "lastOpenedAt": row[4]}

    def bootstrap(self) -> dict:
        with self._lock:
            row = self.db.execute("SELECT id FROM workspaces LIMIT 1").fetchone()
            self.db.execute("UPDATE workspaces SET last_opened_at = ? WHERE id = ?", (utc_now(), row[0]))
            self.db.commit()
            return {"workspace": self.workspace_info(), "notebooks": self.list_notebooks(), "notes": self.list_notes(), "trash": self.list_notes(include_deleted=True), "tags": self.list_tags()}

    def list_notebooks(self) -> list[dict]:
        return [dict(row) for row in self.db.execute("SELECT id, parent_id AS parentId, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt FROM notebooks WHERE deleted_at IS NULL ORDER BY sort_order, name")]

    def list_tags(self) -> list[dict]:
        return [dict(row) for row in self.db.execute("SELECT id, name, created_at AS createdAt FROM tags ORDER BY name")]

    def _note_path(self, note_id: str, deleted: bool = False) -> Path:
        path = (self.trash_dir if deleted else self.notes_dir) / f"{note_id}.md"
        if path.parent not in (self.notes_dir, self.trash_dir):
            raise AppError("非法笔记路径")
        return path

    def _read_body(self, row: sqlite3.Row) -> str:
        path = self._note_path(row["id"], bool(row["deleted_at"]))
        return path.read_text(encoding="utf-8") if path.exists() else ""

    def _note_dict(self, row: sqlite3.Row, include_body: bool = True) -> dict:
        tags = [item[0] for item in self.db.execute("SELECT t.name FROM tags t JOIN note_tags nt ON nt.tag_id = t.id WHERE nt.note_id = ? ORDER BY t.name", (row["id"],))]
        data = {"id": row["id"], "notebookId": row["notebook_id"], "title": row["title"], "tags": tags, "isFavorite": bool(row["is_favorite"]), "createdAt": row["created_at"], "updatedAt": row["updated_at"], "lastOpenedAt": row["last_opened_at"], "deletedAt": row["deleted_at"]}
        if include_body:
            data["body"] = self._read_body(row)
        return data

    def list_notes(self, include_deleted: bool = False) -> list[dict]:
        where = "deleted_at IS NOT NULL" if include_deleted else "deleted_at IS NULL"
        rows = self.db.execute(f"SELECT * FROM notes WHERE {where} ORDER BY updated_at DESC")
        return [self._note_dict(row) for row in rows]

    def _get_note(self, note_id: str, include_deleted: bool = True) -> sqlite3.Row:
        row = self.db.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if row is None or (not include_deleted and row["deleted_at"]):
            raise NotFound("笔记不存在")
        return row

    def _write_atomic(self, path: Path, content: str | bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(content.encode("utf-8") if isinstance(content, str) else content)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

    def create_note(self, payload: dict) -> dict:
        with self._lock:
            note_id = new_id("note")
            timestamp = utc_now()
            notebook_id = payload.get("notebookId") or self.db.execute("SELECT id FROM notebooks WHERE name = '收件箱' AND deleted_at IS NULL LIMIT 1").fetchone()[0]
            title = safe_title(payload.get("title"))
            body = str(payload.get("body") or "")
            self._write_atomic(self._note_path(note_id), body)
            try:
                self.db.execute("INSERT INTO notes(id, notebook_id, title, file_path, is_favorite, created_at, updated_at, last_opened_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)", (note_id, notebook_id, title, f"notes/{note_id}.md", timestamp, timestamp, timestamp))
                self.db.commit()
                self._refresh_fts(note_id, title, body)
                return self._note_dict(self._get_note(note_id))
            except Exception:
                self._note_path(note_id).unlink(missing_ok=True)
                self.db.rollback()
                raise

    def update_note(self, note_id: str, payload: dict) -> dict:
        with self._lock:
            row = self._get_note(note_id, include_deleted=False)
            title = safe_title(payload.get("title", row["title"]))
            body = str(payload.get("body", self._read_body(row)))
            notebook_id = payload.get("notebookId", row["notebook_id"])
            favorite = int(bool(payload.get("isFavorite", row["is_favorite"])))
            timestamp = utc_now()
            self._write_atomic(self._note_path(note_id), body)
            self.db.execute("UPDATE notes SET notebook_id = ?, title = ?, is_favorite = ?, updated_at = ? WHERE id = ?", (notebook_id, title, favorite, timestamp, note_id))
            self.db.execute("DELETE FROM note_tags WHERE note_id = ?", (note_id,))
            for tag_name in payload.get("tags", []):
                self._ensure_tag(str(tag_name), note_id)
            self.db.commit()
            self._refresh_fts(note_id, title, body)
            return self._note_dict(self._get_note(note_id))

    def _ensure_tag(self, name: str, note_id: str | None = None) -> None:
        name = name.strip()
        if not name:
            return
        tag = self.db.execute("SELECT id FROM tags WHERE lower(name) = lower(?)", (name,)).fetchone()
        tag_id = tag[0] if tag else new_id("tag")
        if tag is None:
            self.db.execute("INSERT INTO tags(id, name, created_at) VALUES (?, ?, ?)", (tag_id, name, utc_now()))
        if note_id:
            self.db.execute("INSERT OR IGNORE INTO note_tags(note_id, tag_id) VALUES (?, ?)", (note_id, tag_id))

    def _refresh_fts(self, note_id: str, title: str, body: str) -> None:
        self.db.execute("DELETE FROM notes_fts WHERE note_id = ?", (note_id,))
        self.db.execute("INSERT INTO notes_fts(note_id, title, body) VALUES (?, ?, ?)", (note_id, title, body))
        self.db.commit()

    def open_note(self, note_id: str) -> dict:
        row = self._get_note(note_id, include_deleted=False)
        self.db.execute("UPDATE notes SET last_opened_at = ? WHERE id = ?", (utc_now(), note_id))
        self.db.commit()
        return self._note_dict(self._get_note(note_id))

    def move_note(self, note_id: str, notebook_id: str) -> dict:
        return self.update_note(note_id, {"notebookId": notebook_id})

    def soft_delete(self, note_id: str) -> dict:
        with self._lock:
            row = self._get_note(note_id, include_deleted=False)
            source = self._note_path(note_id)
            target = self._note_path(note_id, deleted=True)
            if source.exists():
                os.replace(source, target)
            timestamp = utc_now()
            self.db.execute("UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?", (timestamp, timestamp, note_id))
            self.db.commit()
            return self._note_dict(self._get_note(note_id))

    def restore(self, note_id: str) -> dict:
        with self._lock:
            row = self._get_note(note_id)
            source = self._note_path(note_id, deleted=True)
            target = self._note_path(note_id)
            if source.exists():
                os.replace(source, target)
            self.db.execute("UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?", (utc_now(), note_id))
            self.db.commit()
            return self._note_dict(self._get_note(note_id))

    def permanent_delete(self, note_id: str) -> None:
        with self._lock:
            self._get_note(note_id)
            self.db.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            self.db.commit()
            self._note_path(note_id).unlink(missing_ok=True)
            self._note_path(note_id, deleted=True).unlink(missing_ok=True)

    def search(self, params: dict) -> list[dict]:
        query = str(params.get("q") or "").strip()
        notebook_id = params.get("notebookId")
        tag = params.get("tag")
        favorite = params.get("favorite") == "1"
        include_trash = params.get("trash") == "1"
        where = ["n.deleted_at IS NOT NULL" if include_trash else "n.deleted_at IS NULL"]
        values: list[str | int] = []
        join = ""
        if query:
            try:
                join += " JOIN notes_fts f ON f.note_id = n.id"
                where.append("f.notes_fts MATCH ?")
                values.append(query.replace('"', ' '))
            except sqlite3.OperationalError:
                where.append("(n.title LIKE ? OR n.file_path LIKE ?)")
                values.extend([f"%{query}%", f"%{query}%"])
        if notebook_id and notebook_id != "all":
            where.append("n.notebook_id = ?"); values.append(notebook_id)
        if favorite:
            where.append("n.is_favorite = 1")
        if tag and tag != "all":
            join += " JOIN note_tags nt ON nt.note_id = n.id JOIN tags t ON t.id = nt.tag_id"
            where.append("t.name = ?"); values.append(tag)
        statement = f"SELECT DISTINCT n.* FROM notes n {join} WHERE {' AND '.join(where)} ORDER BY n.updated_at DESC"
        try:
            rows = list(self.db.execute(statement, values))
        except sqlite3.OperationalError:
            rows = []
        if query and not rows:
            fallback_where = [item.replace("f.notes_fts MATCH ?", "(f.title LIKE ? OR f.body LIKE ?)") for item in where]
            fallback_values = list(values)
            for index, value in enumerate(fallback_values):
                if value == query.replace('"', ' '):
                    fallback_values[index:index + 1] = [f"%{query}%", f"%{query}%"]
                    break
            rows = list(self.db.execute(f"SELECT DISTINCT n.* FROM notes n {join} WHERE {' AND '.join(fallback_where)} ORDER BY n.updated_at DESC", fallback_values))
        return [self._note_dict(row) for row in rows]

    def save_draft(self, note_id: str, content: str) -> dict:
        row = self._get_note(note_id, include_deleted=False)
        saved = utc_now()
        path = self.drafts_dir / f"{note_id}.draft"
        self._write_atomic(path, content)
        self.db.execute("INSERT INTO drafts(note_id, content, saved_at, source_updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(note_id) DO UPDATE SET content=excluded.content, saved_at=excluded.saved_at, source_updated_at=excluded.source_updated_at", (note_id, content, saved, row["updated_at"]))
        self.db.commit()
        return {"noteId": note_id, "savedAt": saved, "recoverable": True}

    def get_draft(self, note_id: str) -> dict | None:
        row = self.db.execute("SELECT note_id AS noteId, content, saved_at AS savedAt, source_updated_at AS sourceUpdatedAt FROM drafts WHERE note_id = ?", (note_id,)).fetchone()
        return dict(row) if row else None

    def import_text(self, name: str, content: str, notebook_id: str | None) -> dict:
        title = re.sub(r"\.(markdown?|txt)$", "", name, flags=re.I)
        return self.create_note({"title": title, "body": content, "notebookId": notebook_id})

    def add_attachment(self, note_id: str, name: str, mime_type: str, data_url: str) -> dict:
        self._get_note(note_id, include_deleted=False)
        if not data_url.startswith("data:") or "," not in data_url:
            raise AppError("附件数据格式无效")
        encoded = data_url.split(",", 1)[1]
        content = base64.b64decode(encoded)
        attachment_id = new_id("attachment")
        extension = Path(name).suffix.lower()[:10] or ".bin"
        relative = f"attachments/{attachment_id}{extension}"
        self._write_atomic(self.attachments_dir / f"{attachment_id}{extension}", content)
        self.db.execute("INSERT INTO attachments(id, note_id, relative_path, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (attachment_id, note_id, relative, name, mime_type, len(content), utc_now()))
        self.db.commit()
        return {"id": attachment_id, "name": name, "mimeType": mime_type, "relativePath": relative, "sizeBytes": len(content)}

    def backup(self) -> bytes:
        with tempfile.TemporaryDirectory() as temporary:
            db_copy = Path(temporary) / "index.sqlite"
            copy = sqlite3.connect(db_copy)
            self.db.backup(copy)
            copy.close()
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                for path in self.root.rglob("*"):
                    if path.is_file() and path.name != "index.sqlite":
                        archive.write(path, path.relative_to(self.root).as_posix())
                archive.write(db_copy, "index.sqlite")
            return output.getvalue()

    def restore_backup(self, payload: bytes) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            temporary_path = Path(temporary)
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                for member in archive.infolist():
                    target = (temporary_path / member.filename).resolve()
                    if not str(target).startswith(str(temporary_path.resolve())):
                        raise AppError("备份包包含非法路径")
                archive.extractall(temporary_path)
            manifest = json.loads((temporary_path / "manifest.json").read_text(encoding="utf-8"))
            if manifest.get("format") != "shiguang-notebook" or manifest.get("version") != FORMAT_VERSION:
                raise AppError("不支持的备份格式")
            if not (temporary_path / "index.sqlite").exists():
                raise AppError("备份包缺少数据库")
            with self._lock:
                self.db.close()
                for child in self.root.iterdir():
                    if child.name == "index.sqlite":
                        continue
                    shutil.rmtree(child) if child.is_dir() else child.unlink()
                for source in temporary_path.iterdir():
                    target = self.root / source.name
                    shutil.copytree(source, target) if source.is_dir() else shutil.copy2(source, target)
                self.db = sqlite3.connect(self.db_path, check_same_thread=False)
                self.db.row_factory = sqlite3.Row
                self.db.execute("PRAGMA foreign_keys = ON")


class Handler(BaseHTTPRequestHandler):
    workspace: Workspace | None = None
    web_root = Path(__file__).parent / "web"

    def log_message(self, format: str, *args) -> None:
        return

    def _json(self, status: int, payload: dict | list) -> None:
        content = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status); self.send_header("Content-Type", "application/json; charset=utf-8"); self.send_header("Content-Length", str(len(content))); self.end_headers(); self.wfile.write(content)

    def _body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0")); raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8") or "{}")

    def _route(self) -> tuple[str, dict]:
        parsed = urlparse(self.path); return parsed.path, {key: values[-1] for key, values in parse_qs(parsed.query).items()}

    def do_GET(self) -> None:
        path, query = self._route()
        try:
            if path == "/api/bootstrap": return self._json(200, self.workspace.bootstrap())
            if path == "/api/search": return self._json(200, self.workspace.search(query))
            if path == "/api/backup":
                payload = self.workspace.backup(); self.send_response(200); self.send_header("Content-Type", "application/zip"); self.send_header("Content-Disposition", "attachment; filename=shiguang-backup.zip"); self.send_header("Content-Length", str(len(payload))); self.end_headers(); self.wfile.write(payload); return
            if path.startswith("/api/drafts/"):
                draft = self.workspace.get_draft(path.rsplit("/", 1)[1]); return self._json(200, draft or {})
            if path.startswith("/api/attachments/"):
                attachment_id = path.rsplit("/", 1)[1]; row = self.workspace.db.execute("SELECT relative_path, mime_type FROM attachments WHERE id = ?", (attachment_id,)).fetchone()
                if row is None: raise NotFound("附件不存在")
                file_path = self.workspace.root / row[0]; payload = file_path.read_bytes(); self.send_response(200); self.send_header("Content-Type", row[1]); self.send_header("Content-Length", str(len(payload))); self.end_headers(); self.wfile.write(payload); return
            return self._static(path)
        except AppError as error: self._json(error.status, {"error": str(error)})
        except Exception as error: self._json(500, {"error": str(error)})

    def do_POST(self) -> None:
        path, _ = self._route()
        try:
            payload = self._body()
            if path == "/api/workspace/open":
                target = Path(payload.get("path") or self.workspace.root).expanduser().resolve()
                previous = self.workspace
                replacement = Workspace(target)
                replacement.db.execute("UPDATE workspaces SET name = ?, path = ?, last_opened_at = ?", (payload.get("name") or replacement.workspace_info()["name"], str(target), utc_now()))
                replacement.db.commit()
                Handler.workspace = replacement
                previous.db.close()
                return self._json(200, replacement.bootstrap())
            if path == "/api/workspace": self.workspace.db.execute("UPDATE workspaces SET name = ?, path = ?", (payload.get("name") or "我的工作台", payload.get("path") or str(self.workspace.root))); self.workspace.db.commit(); return self._json(200, self.workspace.workspace_info())
            if path == "/api/notes": return self._json(201, self.workspace.create_note(payload))
            if path.startswith("/api/notes/"):
                note_id = path.split("/")[3]
                if path.endswith("/open"): return self._json(200, self.workspace.open_note(note_id))
                if path.endswith("/delete"): return self._json(200, self.workspace.soft_delete(note_id))
                if path.endswith("/restore"): return self._json(200, self.workspace.restore(note_id))
                if path.endswith("/permanent"): self.workspace.permanent_delete(note_id); return self._json(200, {"ok": True})
                return self._json(200, self.workspace.update_note(note_id, payload))
            if path == "/api/notebooks":
                timestamp = utc_now(); notebook_id = new_id("book"); self.workspace.db.execute("INSERT INTO notebooks(id, parent_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", (notebook_id, payload.get("parentId") or None, safe_title(payload.get("name")), 0, timestamp, timestamp)); self.workspace.db.commit(); return self._json(201, {"id": notebook_id})
            if path.startswith("/api/notebooks/"):
                notebook_id = path.split("/")[3]
                if path.endswith("/delete"):
                    notebook = self.workspace.db.execute("SELECT name FROM notebooks WHERE id = ? AND deleted_at IS NULL", (notebook_id,)).fetchone()
                    if notebook is None: raise NotFound("笔记本不存在")
                    if notebook[0] == "收件箱": raise AppError("收件箱不能删除")
                    self.workspace.db.execute("UPDATE notes SET notebook_id = (SELECT id FROM notebooks WHERE name='收件箱' AND deleted_at IS NULL LIMIT 1) WHERE notebook_id = ?", (notebook_id,)); self.workspace.db.execute("UPDATE notebooks SET deleted_at = ? WHERE id = ?", (utc_now(), notebook_id)); self.workspace.db.commit(); return self._json(200, {"ok": True})
                self.workspace.db.execute("UPDATE notebooks SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?", (safe_title(payload.get("name")), payload.get("parentId") or None, utc_now(), notebook_id)); self.workspace.db.commit(); return self._json(200, {"ok": True})
            if path == "/api/drafts": return self._json(200, self.workspace.save_draft(payload["noteId"], payload.get("content", "")))
            if path == "/api/import": return self._json(201, self.workspace.import_text(payload.get("name", "导入笔记.md"), payload.get("content", ""), payload.get("notebookId")))
            if path == "/api/attachments": return self._json(201, self.workspace.add_attachment(payload["noteId"], payload["name"], payload.get("mimeType", "application/octet-stream"), payload["dataUrl"]))
            if path == "/api/restore": self.workspace.restore_backup(base64.b64decode(payload["data"])); return self._json(200, {"ok": True})
            raise NotFound("接口不存在")
        except AppError as error: self._json(error.status, {"error": str(error)})
        except Exception as error: self._json(500, {"error": str(error)})

    def _static(self, path: str) -> None:
        relative = unquote(path.lstrip("/")) or "index.html"
        candidate = (self.web_root / relative).resolve()
        if not str(candidate).startswith(str(self.web_root.resolve())) or not candidate.is_file():
            self.send_error(404); return
        content = candidate.read_bytes(); content_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"; self.send_response(200); self.send_header("Content-Type", f"{content_type}; charset=utf-8" if content_type.startswith("text/") else content_type); self.send_header("Content-Length", str(len(content))); self.end_headers(); self.wfile.write(content)


def main() -> None:
    parser = argparse.ArgumentParser(description="拾光本地笔记本")
    parser.add_argument("--workspace", default=os.environ.get("SHIGUANG_WORKSPACE", str(Path(__file__).parent / "data")))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    Handler.workspace = Workspace(Path(args.workspace))
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"拾光本地笔记本已启动 http://{args.host}:{args.port}")
    print(f"工作区 {Handler.workspace.root}")
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close(); Handler.workspace.db.close()


if __name__ == "__main__":
    main()
