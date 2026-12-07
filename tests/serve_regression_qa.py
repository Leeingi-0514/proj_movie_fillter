"""Serve a temporary, neutral-video copy for complete browser regression testing."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import json
import shutil
import sys
import tempfile
from urllib.parse import urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import server


def main():
    source = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix='movieguard-regression-qa-') as temporary:
        root = Path(temporary)
        for name in ['index.html', 'videos.html', 'player.html', 'review.html']:
            shutil.copyfile(source / name, root / name)
        for name in ['src', 'data', 'assets']:
            shutil.copytree(source / name, root / name)
        for media in (root / 'assets/videos').rglob('*.mp4'):
            shutil.copyfile(source / 'tests/fixtures/demo.mp4', media)
        (root / 'data/segments/gonjiam.json').write_text(json.dumps({'title':'곤지암', 'segments':[
            {'id':'qa-a','start':2,'end':13.1,'type':'blur','reason':'회귀 검사 첫 구간','summary':'첫 번째 장면 요약'},
            {'id':'qa-b','start':14,'end':15.8,'type':'blur','reason':'회귀 검사 다음 구간','summary':'두 번째 장면 요약'}
        ]},ensure_ascii=False), encoding='utf-8')
        (root / 'qa').mkdir()
        shutil.copyfile(source / 'tests/fixtures/web-regression.html', root / 'qa/index.html')
        shutil.copyfile(source / 'tests/fixtures/web-regression.js', root / 'qa/web-regression.js')
        # Only the dedicated harness routes are added to the isolated test server.
        server.PUBLIC_FILES = set(server.PUBLIC_FILES) | {'qa/index.html','qa/web-regression.js'}

        class Handler(server.VideoRequestHandler):
            def do_GET(self):
                if urlsplit(self.path).path in {'/qa', '/qa/'}:
                    self.path = '/qa/index.html'
                super().do_GET()

        port = int(sys.argv[1]) if len(sys.argv) > 1 else 8033
        print(f'Regression QA: http://127.0.0.1:{port}/qa/', flush=True)
        with ThreadingHTTPServer(('127.0.0.1',port),partial(Handler,directory=str(root))) as httpd:
            httpd.serve_forever()


if __name__ == '__main__':
    main()
