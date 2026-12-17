// Binary-safe framing for both JSON-RPC and DAP. No terminal translation.
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const limit = 4 * 1024 * 1024;
export function encodeFrame(value) {
  const bytes = encoder.encode(JSON.stringify(value));
  if (bytes.length > limit) throw Error("Tool frame exceeds 4 MiB");
  const header = encoder.encode("Content-Length: " + bytes.length + "\r\n\r\n");
  const frame = new Uint8Array(header.length + bytes.length);
  frame.set(header);
  frame.set(bytes, header.length);
  return frame;
}
export class Frames {
  #header = "";
  #body;
  #offset = 0;
  push(bytes, emit) {
    let i = 0;
    while (i < bytes.length) {
      if (!this.#body) {
        const ch = bytes[i++];
        if (ch > 127 || this.#header.length >= 4096)
          throw Error("Invalid tool header");
        this.#header += String.fromCharCode(ch);
        if (!this.#header.endsWith("\r\n\r\n")) continue;
        const lengths = this.#header
          .split("\r\n")
          .filter((line) => /^content-length:/i.test(line));
        const n =
          lengths.length === 1 &&
          Number(/^content-length:\s*(\d+)$/i.exec(lengths[0])?.[1]);
        if (!n || n > limit) throw Error("Invalid Content-Length");
        this.#body = new Uint8Array(n);
        this.#header = "";
      }
      const n = Math.min(bytes.length - i, this.#body.length - this.#offset);
      this.#body.set(bytes.subarray(i, i + n), this.#offset);
      i += n;
      this.#offset += n;
      if (this.#offset === this.#body.length) {
        const packet = JSON.parse(decoder.decode(this.#body));
        this.#body = undefined;
        this.#offset = 0;
        if (!packet || typeof packet !== "object" || Array.isArray(packet))
          throw Error("Invalid tool packet");
        emit(packet);
      }
    }
  }
  end() {
    if (this.#header || this.#body) throw Error("Truncated tool message");
  }
}
export async function openPipe(vm, file, args, options, receive, exit) {
  const proc = await vm.spawn(file, args, { ...options, pty: false });
  const writer = proc.stdin.getWriter(),
    frames = new Frames();
  let closed = false,
    queued = 0;
  const finish = (reason) => {
    if (closed) return;
    closed = true;
    proc.kill("SIGKILL");
    void proc.close().catch(() => {});
    exit(reason);
  };
  // Consume stderr independently. Project output can contain credentials.
  const drain = proc.stderr.pipeTo(new WritableStream({ write() {} }));
  const stdout = proc.stdout.pipeTo(
    new WritableStream({
      write(chunk) {
        frames.push(chunk, receive);
      },
      close() {
        frames.end();
      },
    }),
  );
  void Promise.all([drain, stdout, proc.ended]).then(
    ([, , status]) => finish("Tool exited: " + (status.code ?? status.type)),
    () => finish("Tool pipe failed"),
  );
  return {
    async send(packet) {
      if (closed) throw Error("Tool stopped");
      const bytes = encodeFrame(packet);
      if (queued + bytes.length > 2 * limit) throw Error("Tool queue full");
      queued += bytes.length;
      try {
        await writer.write(bytes);
      } finally {
        queued -= bytes.length;
      }
    },
    close() {
      finish("Stopped");
    },
  };
}
