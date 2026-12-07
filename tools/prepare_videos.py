"""Create browser-compatible MP4 copies of MOV files and update the video catalog."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlsplit


def convert_video(source, destination):
    ffmpeg = shutil.which('ffmpeg')
    avconvert = shutil.which('avconvert') if sys.platform == 'darwin' else None
    if not ffmpeg and not avconvert:
        raise RuntimeError('MOV 변환에는 macOS의 avconvert 또는 FFmpeg가 필요합니다.')
    handle, temporary = tempfile.mkstemp(prefix='.movieguard-', suffix='.mp4', dir=destination.parent)
    os.close(handle)
    temporary = Path(temporary)
    try:
        if ffmpeg:
            command = [ffmpeg, '-nostdin', '-y', '-i', str(source), '-map', '0:v:0',
                       '-map', '0:a:0?', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium',
                       '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                       '-movflags', '+faststart', str(temporary)]
        else:
            command = [avconvert, '--source', str(source), '--preset', 'Preset1920x1080',
                       '--output', str(temporary), '--replace']
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode or not temporary.exists() or temporary.stat().st_size == 0:
            raise RuntimeError(f'{source.name} 변환 실패: {(result.stderr or result.stdout).strip()}')
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


def prepare_videos(root, include_all=False, converter=convert_video):
    root = Path(root).resolve()
    catalog_path = root / 'data/videos.json'
    original_catalog = catalog_path.read_bytes()
    catalog = json.loads(original_catalog)
    if not isinstance(catalog, dict) or not isinstance(catalog.get('videos'), list):
        raise ValueError('data/videos.json에 videos 배열이 필요합니다.')
    sources = set()
    entries = []
    for entry in catalog['videos']:
        if not isinstance(entry, dict) or not isinstance(entry.get('src'), str):
            raise ValueError('각 영상에는 문자열 src 경로가 필요합니다.')
        url = urlsplit(entry.get('src', ''))
        if Path(unquote(url.path)).suffix.lower() != '.mov':
            continue
        if url.scheme or url.netloc or url.query or url.fragment:
            raise ValueError('MOV 원본은 프로젝트 안의 로컬 파일 경로로 등록해 주세요.')
        source = (root / unquote(url.path)).resolve()
        source.relative_to(root)
        sources.add(source)
        entries.append((entry, source))
    if include_all:
        sources.update(path.resolve() for path in (root / 'assets/videos').rglob('*')
                       if path.is_file() and path.suffix.lower() == '.mov')

    outputs = {}
    for source in sorted(sources):
        source.relative_to(root)
        if not source.is_file():
            raise FileNotFoundError(f'MOV 원본을 찾을 수 없습니다: {source}')
        destination = source.with_name(source.stem + '.web.mp4')
        if destination in outputs.values():
            raise ValueError(f'변환 파일 이름이 중복됩니다: {destination.name}')
        outputs[source] = destination

    for source, destination in outputs.items():
        if (destination.is_file() and destination.stat().st_size > 0
                and destination.stat().st_mtime_ns >= source.stat().st_mtime_ns):
            print(f'이미 준비됨: {destination.name}')
        else:
            print(f'변환 중: {source.name} → {destination.name}', flush=True)
            converter(source, destination)

    changed = False
    for entry, source in entries:
        entry['src'] = outputs[source].relative_to(root).as_posix()
        changed = True
    if changed:
        # Update the catalog only after every conversion succeeds.
        if catalog_path.read_bytes() != original_catalog:
            raise RuntimeError('변환 중 영상 목록이 수정되어 덮어쓰지 않았습니다. 명령을 다시 실행해 주세요.')
        handle, temporary = tempfile.mkstemp(prefix='.videos-', suffix='.json', dir=catalog_path.parent)
        try:
            with os.fdopen(handle, 'w', encoding='utf-8') as stream:
                json.dump(catalog, stream, ensure_ascii=False, indent=2)
                stream.write('\n')
            os.replace(temporary, catalog_path)
        finally:
            Path(temporary).unlink(missing_ok=True)
    return outputs


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--all', action='store_true', help='등록되지 않은 assets/videos 안의 MOV 파일도 변환')
    args = parser.parse_args()
    try:
        result = prepare_videos(Path(__file__).resolve().parent.parent, args.all)
        print(f'웹용 영상 {len(result)}개 준비 완료. 원본 MOV와 필터 구간은 보존했습니다.')
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'{error}\n')
