# Copyright (C) 2026 Posit Software, PBC
#
# Static file server for the Playwright fixtures: serves the current
# directory on 127.0.0.1:<port>.
#
# Unlike `python -m http.server`, it refuses a port another process already
# listens on. On Windows, http.server's SO_REUSEADDR lets a second server bind
# on top of the first, so two runs on one port would share fixtures silently.
# Its listen backlog is also larger than http.server's 5: with parallel
# workers, Windows refuses connections past the backlog, so pages load
# without some of their CSS or scripts.

import socket
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class FixtureServer(ThreadingHTTPServer):
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")
    request_queue_size = 128

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1])
    with FixtureServer(("127.0.0.1", port), QuietHandler) as server:
        # playwright.config.ts waits for this line, not for the URL to answer
        print(f"Fixture server listening on {port}", flush=True)
        server.serve_forever()
