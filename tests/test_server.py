from contextlib import redirect_stdout
from io import BytesIO, StringIO
from pathlib import Path
import tempfile
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import server


class ServerTests(unittest.TestCase):
    def run_main(self, arguments):
        output = StringIO()
        with patch.object(server, 'ThreadingHTTPServer') as factory, \
                patch.object(server, 'get_lan_addresses', return_value=['192.168.0.160']) as addresses, \
                redirect_stdout(output):
            factory.return_value.__enter__.return_value.serve_forever.side_effect = KeyboardInterrupt
            server.main(arguments)
            return factory.call_args.args, output.getvalue(), addresses.called

    def test_default_accepts_lan_connections_and_prints_connectable_address(self):
        args, output, queried = self.run_main([])
        self.assertEqual(args[0], ('0.0.0.0', 8000))
        self.assertIn('http://192.168.0.160:8000/index.html', output)
        self.assertNotIn('http://0.0.0.0', output)
        self.assertTrue(queried)

    def test_explicit_loopback_and_custom_port_remain_available(self):
        args, output, queried = self.run_main(['8123', '--host', '127.0.0.1'])
        self.assertEqual(args[0], ('127.0.0.1', 8123))
        self.assertIn('http://127.0.0.1:8123/index.html', output)
        self.assertFalse(queried)

    def test_files_are_served_from_project_instead_of_callers_working_directory(self):
        args, _, _ = self.run_main([])
        self.assertEqual(args[1].keywords['directory'], str(server.PROJECT_ROOT))

    def test_address_list_omits_loopback_wildcard_and_invalid_addresses(self):
        values = ['127.0.0.1', '0.0.0.0', 'invalid', '1.1.1.1', '169.254.1.2', '192.168.0.160', '192.168.0.160']
        records = [(0, 0, 0, '', (value, 0)) for value in values]
        with patch.object(server.sys, 'platform', 'linux'), \
                patch.object(server.socket, 'getaddrinfo', return_value=records):
            self.assertEqual(server.get_lan_addresses(), ['192.168.0.160'])

    def test_mac_wifi_address_is_found_even_when_hostname_lookup_fails(self):
        with patch.object(server.sys, 'platform', 'darwin'), \
                patch.object(server.socket, 'if_nameindex', return_value=[(1, 'lo0'), (2, 'en0')]), \
                patch.object(server.subprocess, 'run', return_value=SimpleNamespace(returncode=0, stdout='192.168.0.160\n')), \
                patch.object(server.socket, 'getaddrinfo', side_effect=OSError):
            self.assertEqual(server.get_lan_addresses(), ['192.168.0.160'])

    def test_hidden_project_files_are_not_exposed_over_lan(self):
        for path in ['/.git/config', '/%2Egit/config', '/assets/.DS_Store']:
            handler = object.__new__(server.VideoRequestHandler)
            handler.path = path
            handler.send_error = MagicMock()
            self.assertIsNone(handler.send_head())
            self.assertEqual(handler.send_error.call_args.args[0], 404)

    def test_only_application_assets_are_public(self):
        for path in ['index.html', 'videos.html', 'player.html', 'review.html',
                     'src/css/home.css', 'src/css/player.css', 'src/css/review.css',
                     'src/js/home.js', 'src/js/videos.js', 'src/js/catalog.js', 'src/js/player.js', 'src/js/bootstrap.js',
                     'src/js/filter-engine.js', 'src/js/video-layout.js', 'src/js/review.js',
                     'src/js/review-store.js', 'src/js/skip-summary.js', 'data/videos.json',
                     'data/samples/sample-segments.json', 'data/segments/quiet-place.json',
                     'assets/videos/horror/quiet-place.mp4', 'assets/videos/violence/dp.mp4',
                     'assets/videos/sexual/parasite.mp4', 'assets/posters/quiet place_poster.jpeg',
                     'assets/themes/horror.png', 'assets/movieguard-city.png']:
            self.assertTrue(server.is_public_path(path), path)
        for path in ['tools/server.py', 'tools/prepare_videos.py', 'docs/README.md', 'README.md',
                     'package.json', 'tests/test_server.py', '.git/config', 'private/archive.zip',
                     'private/content.js', 'private/runtime.js', 'private/panel.js',
                     'src/js/private.js', 'src/css/private.css', 'data/private.json',
                     'data/samples/private.json', 'assets/private.json', 'assets/posters/secret.txt',
                     'assets/videos/horror/../../tools/server.py', 'assets/videos/horror',
                     'assets/videos/private/clip.mp4', 'assets/videos/horror/nested/clip.mp4',
                     'assets/videos/horror/clip.mov', 'assets/horror/clip.mp4', 'assets/videos.json',
                     'player_script.js', 'style.css']:
            self.assertFalse(server.is_public_path(path), path)

    def test_server_root_is_project_parent_of_tools_directory(self):
        root = Path(__file__).resolve().parents[1]
        self.assertEqual(server.PROJECT_ROOT, root)
        self.assertEqual(Path(server.__file__).resolve(), root / 'tools/server.py')


class RequestTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

    def write(self, route, content=b'page'):
        file = self.root / route
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(content)
        return file

    def request(self, route, byte_range=None, method='GET', real_errors=False):
        # Run the real path/range handler without opening a network socket.
        handler = object.__new__(server.VideoRequestHandler)
        handler.path = route
        handler.directory = str(self.root)
        handler.headers = {'Range': byte_range} if byte_range else {}
        handler.command = method
        handler.wfile = BytesIO()
        handler.send_response = MagicMock()
        handler.send_header = MagicMock()
        handler.end_headers = MagicMock(wraps=lambda: server.VideoRequestHandler.end_headers(handler))
        handler.log_error = MagicMock()
        handler.send_error = MagicMock(wraps=(lambda *args: server.VideoRequestHandler.send_error(handler, *args))
                                       if real_errors else None)
        # Exercise our real cache header logic while replacing only the socket flush.
        with patch.object(server.SimpleHTTPRequestHandler, 'end_headers'):
            if method == 'HEAD':
                handler.do_HEAD()
            else:
                handler.do_GET()
        return handler, dict(call.args for call in handler.send_header.call_args_list)

    def test_pages_scripts_styles_and_data_are_never_stored_after_project_updates(self):
        for route in ['index.html', 'videos.html', 'player.html', 'review.html',
                      'src/js/videos.js', 'src/js/catalog.js', 'src/js/bootstrap.js', 'src/css/home.css',
                      'data/videos.json', 'data/segments/scene.json']:
            self.write(route, b'current source')
            handler, headers = self.request('/' + route + '?v=new-source')
            self.assertEqual(handler.send_response.call_args.args[0], 200, route)
            self.assertEqual(headers['Cache-Control'], 'no-store', route)
            self.assertEqual(handler.wfile.getvalue(), b'current source')

    def test_media_revalidates_without_losing_range_or_head_support(self):
        self.write('assets/videos/horror/scene.mp4', b'0123456789')
        self.write('assets/posters/scene.jpeg', b'poster')
        video, headers = self.request('/assets/videos/horror/scene.mp4', 'bytes=2-5')
        self.assertEqual(video.send_response.call_args.args[0], 206)
        self.assertEqual(headers['Cache-Control'], 'no-cache')
        self.assertEqual(headers['Content-Range'], 'bytes 2-5/10')
        self.assertEqual(video.wfile.getvalue(), b'2345')
        head, headers = self.request('/assets/videos/horror/scene.mp4', method='HEAD')
        self.assertEqual(headers['Cache-Control'], 'no-cache')
        self.assertEqual(head.wfile.getvalue(), b'')
        poster, headers = self.request('/assets/posters/scene.jpeg')
        self.assertEqual(headers['Cache-Control'], 'no-cache')
        self.assertEqual(poster.wfile.getvalue(), b'poster')

    def test_removed_routes_private_paths_and_range_errors_are_not_cached(self):
        for route in ['/videos_script.js?v=old-source', '/src/js/missing.js', '/tools/server.py']:
            handler, headers = self.request(route, real_errors=True)
            self.assertEqual(handler.send_response.call_args.args[0], 404, route)
            self.assertEqual(headers['Cache-Control'], 'no-store', route)
        self.write('assets/videos/horror/scene.mp4', b'0123456789')
        handler, headers = self.request('/assets/videos/horror/scene.mp4', 'bytes=99-')
        self.assertEqual(handler.send_response.call_args.args[0], 416)
        self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_review_routes_shared_runtime_and_json_can_be_loaded(self):
        routes = ['review.html', 'src/css/review.css', 'src/js/review.js',
                  'src/js/review-store.js', 'src/js/skip-summary.js', 'data/videos.json',
                  'data/segments/scene.json', 'data/samples/sample-segments.json']
        for route in routes:
            content = ('file:' + route).encode()
            self.write(route, content)
            handler, headers = self.request('/' + route + '?v=layout-2')
            self.assertEqual(handler.send_response.call_args.args[0], 200, route)
            self.assertEqual(handler.wfile.getvalue(), content)
            self.assertEqual(headers['Content-Length'], str(len(content)))
            handler.send_error.assert_not_called()

    def test_root_request_opens_home_and_encoded_poster_names_load(self):
        self.write('index.html', b'home')
        self.write('assets/posters/quiet place_poster.jpeg', b'image')
        home, _ = self.request('/')
        poster, _ = self.request('/assets/posters/quiet%20place_poster.jpeg')
        self.assertEqual(home.wfile.getvalue(), b'home')
        self.assertEqual(poster.wfile.getvalue(), b'image')

    def test_video_ranges_and_suffix_ranges_return_only_requested_bytes(self):
        self.write('assets/videos/horror/scene.mp4', b'0123456789')
        for byte_range, expected, content_range in [
            ('bytes=2-5', b'2345', 'bytes 2-5/10'),
            ('bytes=7-', b'789', 'bytes 7-9/10'),
            ('bytes=-3', b'789', 'bytes 7-9/10'),
            ('bytes=8-100', b'89', 'bytes 8-9/10')
        ]:
            handler, headers = self.request('/assets/videos/horror/scene.mp4', byte_range)
            self.assertEqual(handler.send_response.call_args.args[0], 206)
            self.assertEqual(headers['Content-Range'], content_range)
            self.assertEqual(headers['Accept-Ranges'], 'bytes')
            self.assertEqual(headers['Content-Length'], str(len(expected)))
            self.assertEqual(handler.wfile.getvalue(), expected)

    def test_head_and_invalid_range_do_not_return_video_body(self):
        self.write('assets/videos/horror/scene.mp4', b'0123456789')
        handler, headers = self.request('/assets/videos/horror/scene.mp4', 'bytes=2-5', method='HEAD')
        self.assertEqual(handler.send_response.call_args.args[0], 206)
        self.assertEqual(headers['Content-Length'], '4')
        self.assertEqual(handler.wfile.getvalue(), b'')
        for byte_range in ['bytes=10-', 'bytes=8-2', 'bytes=-0']:
            handler, headers = self.request('/assets/videos/horror/scene.mp4', byte_range)
            self.assertEqual(handler.send_response.call_args.args[0], 416)
            self.assertEqual(headers['Content-Range'], 'bytes */10')
            self.assertEqual(handler.wfile.getvalue(), b'')

    def test_real_private_files_cannot_be_served_even_when_they_exist(self):
        for route in ['tools/server.py', 'tests/results.json', 'docs/setup.html',
                      'private/settings.json', 'downloads/source.zip', '.git/config',
                      'data/private.json', 'src/js/private.js']:
            self.write(route, b'private')
            handler, _ = self.request('/' + route)
            self.assertEqual(handler.send_error.call_args.args[0], 404, route)
            self.assertEqual(handler.wfile.getvalue(), b'')
        for route in ['/assets/videos/horror/../../../tools/server.py',
                      '/assets/videos/horror/%2e%2e/%2e%2e/%2e%2e/tools/server.py',
                      '/%2egit/config', '/tools/', '/tests/', '/docs/', '/private/', '/downloads/']:
            handler, _ = self.request(route)
            self.assertEqual(handler.send_error.call_args.args[0], 404, route)

    def test_public_symlink_cannot_expose_private_file(self):
        target = self.write('tools/private.mp4', b'private-video')
        public = self.root / 'assets/videos/horror/public.mp4'
        public.parent.mkdir(parents=True)
        try:
            public.symlink_to(target)
        except (OSError, NotImplementedError):
            self.skipTest('Symbolic links are unavailable')
        handler, _ = self.request('/assets/videos/horror/public.mp4')
        self.assertEqual(handler.send_error.call_args.args[0], 404)
        self.assertEqual(handler.wfile.getvalue(), b'')


if __name__ == '__main__':
    unittest.main()
