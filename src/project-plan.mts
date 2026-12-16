import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join } from "node:path";

export type ProjectPlan = {
  image: string;
  workspaceFolder: string;
  forwardPorts: number[];
  remoteUser: string;
};

const maxBytes = 64 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });
const packagedParser = new URL(
  "./browser-relay/devcontainer.mjs",
  import.meta.url,
);

export async function parseProjectPlan(
  text: string,
  parser = packagedParser,
): Promise<ProjectPlan> {
  if (Buffer.byteLength(text) > maxBytes)
    throw Error("devcontainer.json exceeds 64 KiB");
  const { parseDevContainer } = await import(parser.href);
  return parseDevContainer(text, { project: true });
}

async function checkPath(root: string) {
  const dir = join(root, ".devcontainer");
  const file = join(dir, "devcontainer.json");
  if (!(await lstat(dir)).isDirectory() || (await realpath(dir)) !== dir)
    throw Error(".devcontainer must be a regular local directory");
  if (!(await lstat(file)).isFile() || (await realpath(file)) !== file)
    throw Error("devcontainer.json must be a regular local file");
  return file;
}

export async function readProjectPlan(root: string, parser?: URL) {
  const path = await checkPath(root);
  const input = await open(
    path,
    constants.O_RDONLY |
      (process.platform === "win32" ? 0 : constants.O_NOFOLLOW),
  );
  try {
    const info = await input.stat();
    if (!info.isFile() || info.size > maxBytes || info.size < 1)
      throw Error("devcontainer.json must be a regular file of at most 64 KiB");
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = await input.read(
        bytes,
        length,
        bytes.length - length,
        length,
      );
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    const current = await lstat(await checkPath(root));
    if (
      length !== info.size ||
      current.ino !== info.ino ||
      current.dev !== info.dev ||
      current.mtimeMs !== info.mtimeMs ||
      current.size !== info.size
    )
      throw Error("devcontainer.json changed while it was being read");
    return await parseProjectPlan(
      decoder.decode(bytes.subarray(0, length)),
      parser,
    );
  } finally {
    await input.close();
  }
}

export async function readProjectArguments(args: string[]) {
  const [mode, plan, ...flags] = args;
  if (mode !== "--project")
    return { forwards: args, project: null, write: false };
  if (!plan) throw Error("Missing Dev Container launch plan");
  const write = flags[0] === "--project-write";
  if (flags.length > (write ? 1 : 0))
    throw Error("Project mode forwards only the project port");
  return { forwards: [], project: await parseProjectPlan(plan), write };
}
