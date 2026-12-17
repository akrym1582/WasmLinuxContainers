// Same unkernel Debian release as prepare-assets.mjs. The extension may only
// fetch its own sibling asset, never an alternative distribution server.
const size = 77_791_232;
const sha256 =
  "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78";

export async function verifiedImage(signal, sdk) {
  const response = await fetch(new URL("./debian.erofs", import.meta.url), {
    signal,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
  });
  // Fetch decodes HTTP compression. Content-Length describes the wire
  // representation and CORS can hide Content-Encoding. Bound decoded bytes.
  if (response.status !== 200 || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw Error("Expected the complete pinned Debian image.");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset)
        throw Error("Debian image exceeds its pinned size.");
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== size) throw Error("Incomplete Debian image.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  signal.throwIfAborted();
  if (
    Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") !==
    sha256
  )
    throw Error("Debian image failed SHA-256 verification.");
  // vscode.dev can deny fetch(blob:...) even in the creating worker.
  // BaseDisk copies each requested span into the guest's read buffers.
  // The extension terminates this dedicated worker on exit or startup failure.
  return new sdk.BaseDisk({
    size,
    identity: sha256,
    read(offset, length) {
      if (
        !Number.isSafeInteger(offset) ||
        !Number.isSafeInteger(length) ||
        offset < 0 ||
        length < 0 ||
        offset + length > size
      )
        throw Error("Invalid Debian image read.");
      return bytes.subarray(offset, offset + length);
    },
  });
}
