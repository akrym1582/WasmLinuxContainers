const MAX_LENGTH = 64 * 1024;
const MAX_DEPTH = 24;
const ALLOWED = new Set(["image", "workspaceFolder", "forwardPorts", "name"]);
const REPOSITORY_PART = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;
const REGISTRY = /^([a-z0-9]+(?:[.-][a-z0-9]+)*)(?::([0-9]{1,5}))?$/;
const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const SHA256 = /^sha256:[0-9a-f]{64}$/;
const PATH_PART = /^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,254}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;

function decodeJsonc(text) {
  let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const fail = (message) => {
    throw new SyntaxError(
      "devcontainer.json: " + message + " (offset " + pos + ")",
    );
  };

  function skipSpace() {
    while (pos < text.length) {
      switch (text[pos]) {
        case " ":
        case "\t":
        case "\r":
        case "\n":
          pos++;
          continue;
        case "/":
          if (text[pos + 1] === "/") {
            pos += 2;
            while (
              pos < text.length &&
              text[pos] !== "\n" &&
              text[pos] !== "\r"
            )
              pos++;
            continue;
          }
          if (text[pos + 1] === "*") {
            const end = text.indexOf("*/", pos + 2);
            if (end < 0) fail("unterminated block comment");
            pos = end + 2;
            continue;
          }
      }
      return;
    }
  }

  function stringValue() {
    const start = pos++;
    while (pos < text.length) {
      const ch = text[pos++];
      if (ch === "\\") pos++;
      else if (ch === '"') {
        try {
          return JSON.parse(text.slice(start, pos));
        } catch {
          fail("invalid JSON string");
        }
      }
    }
    fail("unterminated string");
  }

  function readCollection(depth, opener) {
    pos++;
    const object = opener === "{";
    const closer = object ? "}" : "]";
    const result = object ? Object.create(null) : [];
    skipSpace();
    while (text[pos] !== closer) {
      if (object) {
        if (text[pos] !== '"') fail("expected a quoted property name");
        const key = stringValue();
        if (Object.hasOwn(result, key))
          fail("duplicate key " + JSON.stringify(key));
        skipSpace();
        if (text[pos++] !== ":") fail("expected ':'");
        result[key] = readValue(depth + 1);
      } else {
        result.push(readValue(depth + 1));
      }
      skipSpace();
      if (text[pos] === closer) break;
      if (text[pos++] !== ",") fail("expected ',' or '" + closer + "'");
      skipSpace();
    }
    pos++;
    return result;
  }

  function readValue(depth) {
    skipSpace();
    if (depth > MAX_DEPTH) fail("nesting exceeds " + MAX_DEPTH);
    const ch = text[pos];
    if (ch === "{" || ch === "[") return readCollection(depth, ch);
    if (ch === '"') return stringValue();
    for (const [literal, value] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ]) {
      if (text.startsWith(literal, pos)) {
        pos += literal.length;
        return value;
      }
    }
    number.lastIndex = pos;
    const match = number.exec(text);
    if (match) {
      pos = number.lastIndex;
      const value = Number(match[0]);
      if (!Number.isFinite(value)) fail("non-finite number");
      return value;
    }
    fail("expected a JSON value");
  }

  const result = readValue(0);
  skipSpace();
  if (pos !== text.length) fail("unexpected trailing input");
  return result;
}

function validImage(image) {
  if (typeof image !== "string" || !image || image.length > 512) return false;
  if (/\s/u.test(image) || CONTROL.test(image)) return false;
  const split = image.split("@");
  if (split.length > 2 || (split.length === 2 && !SHA256.test(split[1])))
    return false;
  let [repository] = split;
  const colon = repository.lastIndexOf(":");
  if (colon > repository.lastIndexOf("/")) {
    if (!TAG.test(repository.slice(colon + 1))) return false;
    repository = repository.slice(0, colon);
  }
  if (repository.length > 255) return false;
  const parts = repository.split("/");
  const first = parts[0];
  if (parts.length > 1 && (first === "localhost" || /[.:]/.test(first))) {
    const host = REGISTRY.exec(parts.shift());
    if (!host || (host[2] && (Number(host[2]) < 1 || Number(host[2]) > 65535)))
      return false;
  }
  return parts.every((part) => REPOSITORY_PART.test(part));
}

function validWorkspace(folder) {
  if (
    typeof folder !== "string" ||
    !folder.startsWith("/") ||
    folder.length > 4096
  )
    return false;
  return folder
    .slice(1)
    .split("/")
    .every(
      (part) =>
        part !== "." &&
        part !== ".." &&
        PATH_PART.test(part) &&
        !/\s/u.test(part),
    );
}

function invalid(message) {
  throw new TypeError("devcontainer.json: " + message);
}

/**
 * Read the project's small image-only JSONC subset. This is a plan, not an
 * executor: it never pulls images, follows URLs, evaluates substitutions,
 * mounts paths, runs lifecycle commands, or selects the guest architecture.
 */
export function parseDevContainer(text, { project = false } = {}) {
  if (typeof text !== "string") invalid("expected JSONC text");
  if (text.length > MAX_LENGTH) invalid("input exceeds 64 KiB of text");
  const config = decodeJsonc(text);
  if (config == null || typeof config !== "object" || Array.isArray(config))
    invalid("expected one object");
  for (const key of Object.keys(config)) {
    if (!ALLOWED.has(key) && !(project && key === "remoteUser"))
      invalid("unsupported property " + JSON.stringify(key));
  }
  if (!validImage(config.image))
    invalid(
      "image must be one OCI image reference (repository, optional tag or SHA-256 digest)",
    );
  if (
    Object.hasOwn(config, "name") &&
    (typeof config.name !== "string" ||
      config.name.trim().length === 0 ||
      config.name.length > 128 ||
      CONTROL.test(config.name))
  )
    invalid(
      "name must be a non-empty plain display string (up to 128 characters)",
    );

  const workspaceFolder = Object.hasOwn(config, "workspaceFolder")
    ? config.workspaceFolder
    : "/work";
  if (!validWorkspace(workspaceFolder))
    invalid(
      "workspaceFolder must be an absolute POSIX path with ordinary segments",
    );

  const forwardPorts = Object.hasOwn(config, "forwardPorts")
    ? config.forwardPorts
    : [];
  if (
    !Array.isArray(forwardPorts) ||
    forwardPorts.length > 1 ||
    forwardPorts.some(
      (port) => !Number.isInteger(port) || port < 1 || port > 65535,
    )
  )
    invalid(
      "forwardPorts may contain one integer guest loopback port from 1 to 65535",
    );

  const result = { image: config.image, workspaceFolder, forwardPorts };
  if (!project) return result;
  if (!/^\/(?:work|workspace|workspaces)(?:\/|$)/u.test(workspaceFolder))
    invalid("workspaceFolder must be beneath /work, /workspace or /workspaces");
  const remoteUser = Object.hasOwn(config, "remoteUser")
    ? config.remoteUser
    : "1000:1000";
  if (
    typeof remoteUser !== "string" ||
    !/^(?:1000(?::1000)?|[a-z_][a-z0-9_-]{0,30})$/u.test(remoteUser) ||
    remoteUser === "root"
  )
    invalid("remoteUser must be non-root and map to guest UID and GID 1000");
  return { ...result, remoteUser };
}
