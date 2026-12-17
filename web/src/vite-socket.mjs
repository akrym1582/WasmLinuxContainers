// Only Vite's text protocol on the preview's guest loopback port.
export async function viteSocket(vm, port, path, deliver, signal) {
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !/^\/[\w./-]*(?:\?token=[\w-]+)?$/.test(path)
  )
    throw Error("Invalid HMR target");
  const socket = await vm.connect(port, { timeout: 5000 });
  const writer = socket.writable.getWriter(),
    reader = socket.readable.getReader();
  const encoder = new TextEncoder(),
    decoder = new TextDecoder("utf-8", { fatal: true });
  const key = crypto.getRandomValues(new Uint8Array(16)).toBase64();
  const accept = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-1",
      encoder.encode(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"),
    ),
  ).toBase64();
  let ready = false,
    closed = false;
  function close() {
    if (!closed) {
      closed = true;
      socket.close();
      deliver("close");
      signal.removeEventListener("abort", close);
    }
  }
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", close, { once: true });
  async function send(text, opcode = 1) {
    if (!ready || closed) return;
    const bytes = opcode === 1 ? encoder.encode(text) : text;
    const n = bytes.length;
    if (n > 65535) return close();
    const header =
      n < 126 ? [128 | opcode, 128 | n] : [128 | opcode, 254, n >> 8, n & 255];
    const mask = crypto.getRandomValues(new Uint8Array(4));
    const frame = new Uint8Array(header.length + 4 + n);
    frame.set(header);
    frame.set(mask, header.length);
    for (let i = 0; i < n; i++)
      frame[header.length + 4 + i] = bytes[i] ^ mask[i % 4];
    await writer.write(frame);
  }
  async function pump() {
    const host = "127.0.0.1:" + port;
    await writer.write(
      encoder.encode(
        [
          "GET " + path + " HTTP/1.1",
          "Host: " + host,
          "Origin: http://" + host,
          "Upgrade: websocket",
          "Connection: Upgrade",
          "Sec-WebSocket-Key: " + key,
          "Sec-WebSocket-Version: 13",
          "Sec-WebSocket-Protocol: vite-hmr",
          "",
          "",
        ].join("\r\n"),
      ),
    );
    let pending = new Uint8Array();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const buffer = new Uint8Array(pending.length + value.length);
      buffer.set(pending);
      buffer.set(value, pending.length);
      pending = buffer;
      if (!ready) {
        const end = buffer.findIndex(
          (v, i) =>
            v === 13 &&
            buffer[i + 1] === 10 &&
            buffer[i + 2] === 13 &&
            buffer[i + 3] === 10,
        );
        if (end === -1) {
          if (buffer.length > 8192) return;
          continue;
        }
        const header = decoder.decode(buffer.slice(0, end));
        if (
          !header.startsWith("HTTP/1.1 101 ") ||
          header.match(/^sec-websocket-accept: *([^\s]+)\r?$/im)?.[1] !== accept
        )
          return;
        pending = buffer.slice(end + 4);
        ready = true;
        deliver("open");
      }
      while (pending.length >= 2) {
        const op = pending[0] & 15;
        if ((pending[0] & 240) !== 128 || pending[1] & 128) return;
        const length = pending[1];
        const offset = length < 126 ? 2 : length === 126 ? 4 : 10;
        if (pending.length < offset) break;
        const view = new DataView(pending.buffer, pending.byteOffset);
        const n =
          offset === 2
            ? length
            : offset === 4
              ? view.getUint16(2)
              : Number(view.getBigUint64(2));
        if (n > 1048576) return;
        if (pending.length < offset + n) break;
        const body = pending.slice(offset, offset + n);
        pending = pending.slice(offset + n);
        if (op === 8) return;
        if (op === 9) await send(body, 10);
        if (op === 1) deliver("message", decoder.decode(body));
      }
    }
  }
  void pump()
    .catch(() => {})
    .finally(close);
  return { send, close };
}
