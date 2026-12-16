from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import os,re
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if os.environ.get("WLC_NO_ISOLATION") != "1":
            self.send_header("Cross-Origin-Opener-Policy","same-origin")
            self.send_header("Cross-Origin-Embedder-Policy","require-corp")
        super().end_headers()
    def do_GET(self):
        target=self.path.split("?")[0]
        if target.startswith("/preview/"):
            self.send_error(404,"Guest response must not come from static server")
            return
        spec=self.headers.get("Range")
        if target != "/debian.erofs" or not spec:
            return super().do_GET()
        with open("debian.erofs","rb") as f:
            size=os.fstat(f.fileno()).st_size
            m=re.fullmatch(r"bytes=(\d+)-(\d*)",spec)
            if not m or int(m[1])>=size: self.send_error(416); return
            start=int(m[1]);end=min(size-1,int(m[2]) if m[2] else size-1)
            if end<start: self.send_error(416); return
            self.send_response(206)
            self.send_header("Content-Type","application/octet-stream")
            self.send_header("Content-Range",f"bytes {start}-{end}/{size}")
            self.send_header("Accept-Ranges","bytes")
            self.send_header("Content-Length",str(end-start+1))
            self.end_headers()
            f.seek(start); self.wfile.write(f.read(end-start+1))
port = int(os.environ.get("WLC_PROBE_PORT", "4291"))
ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
