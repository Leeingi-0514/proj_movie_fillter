"""Preview the organized app with a neutral test video, on this computer only."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import tempfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from server import VideoRequestHandler

def main():
    source = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix='movieguard-organized-qa-') as temporary:
        root = Path(temporary)
        for name in ['index.html','videos.html','player.html','review.html']:
            shutil.copyfile(source / name, root / name)
        for name in ['src','data','assets']:
            shutil.copytree(source / name, root / name)
        for media in (root / 'assets/videos').rglob('*.mp4'):
            shutil.copyfile(source / 'tests/fixtures/demo.mp4', media)
        port = int(sys.argv[1]) if len(sys.argv) > 1 else 8030
        print(f'Neutral-video QA: http://127.0.0.1:{port}/player.html?video=gonjiam', flush=True)
        with ThreadingHTTPServer(('127.0.0.1',port),partial(VideoRequestHandler,directory=str(root))) as server:
            server.serve_forever()
if __name__ == '__main__': main()
