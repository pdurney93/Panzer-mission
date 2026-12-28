#!/usr/bin/env python3
"""Local HTTP server for Iron Front Command with HTTP Range support (required for video seeking)."""
import argparse
import functools
import http.server
import os
from pathlib import Path
import socketserver
import webbrowser

ROOT = Path(__file__).resolve().parent


class RangeHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.ttf': 'font/ttf',
        '.webm': 'video/webm',
        '.webp': 'image/webp',
        '.html': 'text/html',
        '.json': 'application/json',
    }

    def do_POST(self):
        if not (ROOT / "film_lab").is_dir():
            self.send_error(405, "Read-only playback folder")
            return
        from film_lab.http_api import handle
        handle(self)

    def end_headers(self):
        self.send_header("X-Frame-Options", "DENY")
        self.send_header('Accept-Ranges', 'bytes')
        super().end_headers()

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            for index in ('index.html', 'index.htm'):
                candidate = os.path.join(path, index)
                if os.path.isfile(candidate):
                    path = candidate
                    break
            else:
                self.send_error(403, 'Directory listing disabled')
                return None
        try:
            file_size = os.path.getsize(path)
            f = open(path, 'rb')
        except OSError:
            self.send_error(404, 'File not found')
            return None

        range_header = self.headers.get('Range')
        if range_header:
            import re
            match = re.match(r'bytes=(\d+)-(\d*)', range_header)
            if match:
                start = int(match.group(1))
                end = int(match.group(2)) if match.group(2) else file_size - 1
                end = min(end, file_size - 1)
                if start > end or start >= file_size:
                    f.close()
                    self.send_response(416)
                    self.send_header('Content-Range', f'bytes */{file_size}')
                    self.end_headers()
                    return None
                self.send_response(206)
                self.send_header('Content-Type', self.guess_type(path))
                self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
                self.send_header('Content-Length', str(end - start + 1))
                self.end_headers()
                f.seek(start)
                self._remaining = end - start + 1
                self._range_file = f
                return _BoundedReader(f, end - start + 1)
        self.send_response(200)
        self.send_header('Content-Type', self.guess_type(path))
        self.send_header('Content-Length', str(file_size))
        self.end_headers()
        return f

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            # Media seeking and clip changes can cancel a range request.
            pass
        finally:
            try:
                source.close()
            except Exception:
                pass


class _BoundedReader:
    def __init__(self, fileobj, remaining):
        self.fileobj = fileobj
        self.remaining = remaining

    def read(self, size=-1):
        if self.remaining <= 0:
            return b''
        if size < 0 or size > self.remaining:
            size = self.remaining
        data = self.fileobj.read(size)
        self.remaining -= len(data)
        return data

    def close(self):
        self.fileobj.close()


def main():
    parser = argparse.ArgumentParser(description='Serve Iron Front Command locally.')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    os.chdir(ROOT)

    handler = functools.partial(RangeHandler, directory=str(ROOT))
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    try:
        httpd = socketserver.ThreadingTCPServer(('127.0.0.1', args.port), handler)
    except OSError:
        httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)

    url = f'http://127.0.0.1:{httpd.server_address[1]}/'
    print(f'Iron Front Command is running at {url}')
    print('Keep this window open while playing. Press Ctrl+C to stop.')
    if not args.no_browser:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
