export function forwardGuestPort(vm, port, onStatus) {
  const endpoint = new URL("/__wlc/inbound/", location.href);
  endpoint.protocol = "ws:";
  const control = new WebSocket(new URL("control", endpoint));
  const dispose = new AbortController();
  control.addEventListener("open", () => control.send(String(port)));
  control.addEventListener("message", (message) => {
    const data = JSON.parse(message.data);
    if (data.url) {
      const url = new URL(data.url);
      if (url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port)
        onStatus(url.href);
    } else if (/^[0-9a-f-]{36}$/u.test(data.connect)) {
      void connect(
        vm,
        port,
        new URL(data.connect, endpoint),
        dispose.signal,
      ).catch(() => {});
    }
  });
  control.addEventListener("close", () => {
    dispose.abort();
    onStatus(null);
  });
  return () => {
    dispose.abort();
    control.close();
  };
}

async function connect(vm, port, address, signal) {
  const guest = await vm.connect(port, { timeout: 5_000 });
  if (signal.aborted) return guest.close();
  const ws = new WebSocket(address);
  ws.binaryType = "arraybuffer";
  const stop = () => {
    ws.close();
    guest.close();
  };
  signal.addEventListener("abort", stop, { once: true });
  const writer = guest.writable.getWriter();
  let queued = 0;
  let write = Promise.resolve();
  ws.addEventListener("message", ({ data }) => {
    if (data === "eof") {
      write = write.then(() => writer.close());
    } else if (
      data instanceof ArrayBuffer &&
      queued + data.byteLength <= 512 * 1024
    ) {
      queued += data.byteLength;
      write = write.then(async () => {
        await writer.write(new Uint8Array(data));
        queued -= data.byteLength;
      });
    } else stop();
    void write.catch(stop);
  });
  ws.addEventListener(
    "close",
    () => {
      signal.removeEventListener("abort", stop);
      guest.close();
    },
    { once: true },
  );
  ws.addEventListener(
    "open",
    () => {
      void guest.readable
        .pipeTo(
          new WritableStream({
            async write(chunk) {
              for (let start = 0; start < chunk.length; start += 64 * 1024) {
                while (
                  ws.readyState === WebSocket.OPEN &&
                  ws.bufferedAmount > 256 * 1024
                )
                  await new Promise((resolve) => setTimeout(resolve, 10));
                if (ws.readyState !== WebSocket.OPEN)
                  throw new Error("Forward closed");
                ws.send(chunk.subarray(start, start + 64 * 1024));
              }
            },
            close() {
              if (ws.readyState === WebSocket.OPEN) ws.send("eof");
            },
            abort: stop,
          }),
          { signal },
        )
        .catch(stop);
    },
    { once: true },
  );
}
