import json
from pathlib import Path
import tempfile
import unittest
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from prepare_videos import prepare_videos


class PrepareVideosTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / 'assets/videos/horror').mkdir(parents=True)
        (self.root / 'data').mkdir()
        self.catalog = self.root / 'data/videos.json'

    def write_catalog(self, videos):
        self.catalog.write_text(json.dumps({'videos': videos}))

    def convert(self, source, destination):
        destination.write_bytes(b'converted:' + source.read_bytes())

    def test_converts_mov_updates_only_src_and_preserves_original(self):
        source = self.root / 'assets/videos/horror/scene.MOV'
        source.write_bytes(b'original')
        entry = {'id': 'scene', 'src': 'assets/videos/horror/scene.MOV', 'segments': 'data/segments/scene.json', 'theme': 'horror'}
        self.write_catalog([entry])
        prepare_videos(self.root, converter=self.convert)
        entry['src'] = 'assets/videos/horror/scene.web.mp4'
        self.assertEqual(json.loads(self.catalog.read_text())['videos'], [entry])
        self.assertEqual(source.read_bytes(), b'original')
        self.assertEqual((self.root / entry['src']).read_bytes(), b'converted:original')

    def test_failure_keeps_catalog_unchanged(self):
        (self.root / 'assets/videos/horror/scene.mov').write_bytes(b'original')
        self.write_catalog([{'src': 'assets/videos/horror/scene.mov'}])
        before = self.catalog.read_bytes()
        def fail(source, destination):
            raise RuntimeError('conversion failed')
        with self.assertRaises(RuntimeError):
            prepare_videos(self.root, converter=fail)
        self.assertEqual(self.catalog.read_bytes(), before)

    def test_all_prepares_unregistered_movies_without_inventing_catalog_entries(self):
        (self.root / 'assets/videos/horror/미등록.mov').write_bytes(b'original')
        self.write_catalog([])
        prepare_videos(self.root, include_all=True, converter=self.convert)
        self.assertTrue((self.root / 'assets/videos/horror/미등록.web.mp4').exists())
        self.assertEqual(json.loads(self.catalog.read_text()), {'videos': []})
        def fail(source, destination):
            raise AssertionError('Unchanged files must not be converted again')
        prepare_videos(self.root, include_all=True, converter=fail)

    def test_missing_or_remote_source_does_not_rewrite_catalog(self):
        for source in ['assets/videos/horror/missing.mov', 'https://example.com/scene.mov']:
            self.write_catalog([{'src': source}])
            before = self.catalog.read_bytes()
            with self.assertRaises((ValueError, FileNotFoundError)):
                prepare_videos(self.root, converter=self.convert)
            self.assertEqual(self.catalog.read_bytes(), before)

    def test_concurrent_catalog_edit_is_preserved(self):
        (self.root / 'assets/videos/horror/scene.mov').write_bytes(b'original')
        self.write_catalog([{'src': 'assets/videos/horror/scene.mov'}])
        updated = [{'src': 'assets/videos/horror/scene.mov', 'title': '수정한 제목'}]
        def edit_during_conversion(source, destination):
            self.convert(source, destination)
            self.write_catalog(updated)
        with self.assertRaises(RuntimeError):
            prepare_videos(self.root, converter=edit_during_conversion)
        self.assertEqual(json.loads(self.catalog.read_text())['videos'], updated)


    def test_all_scans_only_the_media_directory(self):
        (self.root / 'assets/videos/horror/clip.mov').write_bytes(b'video')
        (self.root / 'assets/old-private.mov').write_bytes(b'outside-media')
        self.write_catalog([])
        outputs = prepare_videos(self.root, include_all=True, converter=self.convert)
        self.assertEqual(len(outputs), 1)
        self.assertFalse((self.root / 'assets/old-private.web.mp4').exists())

    def test_mp4_catalog_needs_no_conversion(self):
        entry = {'src': 'assets/videos/horror/clip.mp4', 'segments': 'data/segments/clip.json'}
        self.write_catalog([entry])
        before = self.catalog.read_bytes()
        def fail(source, destination):
            raise AssertionError('MP4 must not be converted')
        self.assertEqual(prepare_videos(self.root, converter=fail), {})
        self.assertEqual(self.catalog.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
