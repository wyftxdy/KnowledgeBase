import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Handler, Workspace
from http.server import ThreadingHTTPServer

class HttpTests(unittest.TestCase):
    def test_bootstrap_and_note_api(self):
        with tempfile.TemporaryDirectory() as directory:
            workspace = Workspace(Path(directory) / 'library')
            Handler.workspace = workspace
            server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                base = f'http://127.0.0.1:{server.server_port}'
                bootstrap = json.loads(urlopen(f'{base}/api/bootstrap').read())
                payload = json.dumps({'title': 'HTTP 笔记', 'body': '接口正文'}).encode()
                request = Request(f'{base}/api/notes', data=payload, headers={'Content-Type': 'application/json'}, method='POST')
                created = json.loads(urlopen(request).read())
                search = json.loads(urlopen(f'{base}/api/search?{urlencode({'q': '接口正文'})}').read())
                import_payload = json.dumps({'name': '导入.txt', 'content': '导入正文内容'}).encode()
                import_request = Request(f'{base}/api/import', data=import_payload, headers={'Content-Type': 'application/json'}, method='POST')
                imported = json.loads(urlopen(import_request).read())
                self.assertEqual(imported['body'], '导入正文内容')
                self.assertEqual(bootstrap['workspace']['name'], '我的工作台')
                self.assertEqual(created['title'], 'HTTP 笔记')
                self.assertEqual(search[0]['id'], created['id'])
            finally:
                server.shutdown()
                server.server_close()
                workspace.db.close()

if __name__ == '__main__': unittest.main()
