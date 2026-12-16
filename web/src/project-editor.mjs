import { exec, WORKSPACE } from "./linux.mjs";

const maxBytes = 512 * 1024;
const maxFiles = 256;
import { projectEditorPath, projectNamePart } from "./project-path.mjs";

function filePath(project, relative) {
  if (!projectNamePart.test(project.directory) || !projectEditorPath(relative))
    throw new Error("This file is outside the allowed project text paths.");
  return WORKSPACE + "/" + project.directory + "/" + relative;
}

const regular = `
  [ "$(realpath -e -- "$1")" = "$1" ] && [ -f "$1" ] && [ "$(stat -c %h -- "$1")" = 1 ] ||
    { echo 'Expected a regular project text file, not a symlink or hard link.' >&2; exit 1; }
`;

export async function listProjectFiles(vm, project) {
  if (!projectNamePart.test(project.directory))
    throw new Error("Invalid project folder.");
  const root = WORKSPACE + "/" + project.directory;
  // Use NUL delimiters to preserve file boundaries; allow only conservative,
  // visible project text paths in the editor. Never follow symlinks.
  const script = `
    set -eu
    [ "$(realpath -e -- "$1")" = "$1" ] && [ -d "$1" ]
    cd -- "$1"
    if command -v git >/dev/null && [ -d .git ] && [ ! -L .git ]; then
      git -c core.fsmonitor=false -c core.hooksPath=/dev/null ls-files -z --cached -- . | head -zc 65536
    else
      find -P . -maxdepth 8 \\( -name '.*' ! -name . -o -name node_modules -o -name dist -o -name build -o -name bin -o -name obj -o -name vendor \\) -prune -o -type f -size -524289c -printf '%P\\0' | head -zc 65536
    fi
  `;
  const list = await exec(vm, "sh", ["-ec", script, "wlc", root], {
    maxBuffer: 65536,
    signal: AbortSignal.timeout(8000),
  });
  const paths = list.split("\0");
  paths.pop(); // incomplete entry when the output cap was reached
  return [...new Set(paths.filter(projectEditorPath))]
    .sort()
    .slice(0, maxFiles);
}

async function digest(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function readProjectFile(vm, project, relative) {
  const file = filePath(project, relative);
  const script = `
    set -eu
    ${regular}
    head -c 524289 -- "$1" | base64 -w 0
  `;
  const en = await exec(vm, "sh", ["-ec", script, "wlc", file], {
    maxBuffer: 710000,
    signal: AbortSignal.timeout(8000),
  });
  const bytes = Uint8Array.from(atob(en), (character) =>
    character.charCodeAt(0),
  );
  if (bytes.length > maxBytes)
    throw new Error("Project files must be 512 KiB or smaller.");
  try {
    const value = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    if (value.includes("\0")) throw new Error();
    return {
      value,
      revision: await digest(bytes),
      crlf: value.includes("\r\n") && !/(?<!\r)\n/u.test(value),
    };
  } catch {
    throw new Error("The editor accepts plain UTF-8 project text only.");
  }
}

export async function saveProjectFile(vm, project, relative, source, previous) {
  const file = filePath(project, relative);
  const value = previous.crlf ? source.replace(/\r?\n/gu, "\r\n") : source;
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > maxBytes || value.includes("\0"))
    throw new Error("The editor saves UTF-8 project text up to 512 KiB.");
  if (!/^[a-f0-9]{64}$/u.test(previous.revision))
    throw new Error("Reload the project file before saving.");
  const script = `
    set -eu
    ${regular}
    tmp=$(mktemp -- "$1.wlc.XXXXXX")
    trap 'rm -f -- "$tmp"' EXIT
    cat > "$tmp"
    chmod --reference="$1" -- "$tmp"
    ${regular}
    [ "$(stat -c %s -- "$1")" -le 524288 ] &&
      [ "$(sha256sum -- "$1" | cut -d ' ' -f 1)" = "$2" ] ||
      { echo 'Project file changed on disk. Copy unsaved edits, then reload to compare.' >&2; exit 1; }
    mv -fT -- "$tmp" "$1"
    sync
  `;
  await exec(vm, "sh", ["-ec", script, "wlc", file, previous.revision], {
    input: value,
    signal: AbortSignal.timeout(15000),
    maxBuffer: 4096,
  });
  if (!(await vm.sync({ timeout: 8000 })))
    throw new Error(
      "The file was written but the browser disk may not have flushed; reload to verify.",
    );
  return { value, revision: await digest(bytes), crlf: previous.crlf };
}
