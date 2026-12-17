export type BlobRef = { path: string; mode: string; sha: string; size: number };
export type Target = {
  repo: string;
  branch: string;
  base: string;
  folder: string;
};
export function safePath(path: string) {
  if (
    !path ||
    path
      .split("/")
      .some(
        (x) =>
          !x ||
          x === "." ||
          x === ".." ||
          x.toLowerCase() === ".git" ||
          /[\\\p{Cc}]/u.test(x),
      )
  )
    throw Error("Unsupported repository path");
}
function oid(value: string) {
  if (!/^[a-f0-9]{40}$/.test(value)) throw Error("Invalid Git object");
  return value;
}
export function validateTree(entries: BlobRef[]) {
  let size = 0;
  if (entries.length > 2000) throw Error("Snapshot exceeds 2000 files");
  for (const e of entries) {
    safePath(e.path);
    oid(e.sha);
    if (!["100644", "100755"].includes(e.mode))
      throw Error("Links and submodules are unsupported");
    if (
      !Number.isSafeInteger(e.size) ||
      e.size < 0 ||
      e.size > 4194304 ||
      (size += e.size) > 32 * 1024 * 1024
    )
      throw Error("Snapshot size limit exceeded");
  }
  return entries;
}
export function difference(before: BlobRef[], after: BlobRef[]) {
  const old = new Map(before.map((e) => [e.path, e]));
  const changed = after.filter((e) => {
    const prev = old.get(e.path);
    old.delete(e.path);
    return e.sha !== prev?.sha || e.mode !== prev?.mode;
  });
  return { changed, removed: [...old.values()] };
}
export function github(
  { repo, branch }: Pick<Target, "repo" | "branch">,
  token?: string,
) {
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || !/^[-\w./]+$/.test(branch))
    throw Error("Invalid repository or branch");
  safePath(repo);
  safePath(branch);
  const ref = "heads/" + branch;
  async function api(
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
  ) {
    if (body && !token) throw Error("Sign in to GitHub");
    const r = await fetch(
      "https://api.github.com/" +
        (path === "graphql"
          ? "graphql"
          : "repos/" + repo + (path ? "/git/" + path : "")),
      {
        method,
        signal: AbortSignal.timeout(30000),
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    if (!r.ok)
      throw Error(
        "GitHub HTTP " +
          r.status +
          ({
            401: " — sign in again",
            403: " — check access or rate limit",
            409: " — conflict or empty repository",
            422: " — update refused",
          }[r.status] ?? ""),
      );
    return r.json();
  }
  async function head() {
    return oid((await api("ref/" + ref)).object.sha);
  }
  async function tree(base: string) {
    const response = await api("trees/" + oid(base) + "?recursive=1");
    if (response.truncated) throw Error("GitHub truncated the tree");
    return validateTree(
      response.tree.filter((e: BlobRef) => e.mode !== "040000"),
    );
  }
  async function blob(e: BlobRef) {
    const data = await api("blobs/" + oid(e.sha));
    if (data.encoding !== "base64" || data.size !== e.size)
      throw Error("Invalid GitHub blob");
    const raw = atob(data.content);
    if (raw.startsWith("version https://git-lfs.github.com/spec/"))
      throw Error("Git LFS is unsupported");
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const header = new TextEncoder().encode("blob " + bytes.length + "\0");
    const obj = new Uint8Array(header.length + bytes.length);
    obj.set(header);
    obj.set(bytes, header.length);
    const sum = new Uint8Array(await crypto.subtle.digest("SHA-1", obj));
    if (
      bytes.length !== e.size ||
      Array.from(sum, (b) => b.toString(16).padStart(2, "0")).join("") !== e.sha
    )
      throw Error("Git blob mismatch");
    return bytes;
  }
  async function publish(
    base: string,
    diff: ReturnType<typeof difference>,
    message: string,
    read: (file: BlobRef) => Promise<string>,
  ) {
    async function check() {
      if ((await head()) !== base)
        throw Error(
          "Branch changed. Import into a fresh directory and reconcile first.",
        );
    }
    await check();
    const parent = await api("commits/" + oid(base));
    const updates: {
      path: string;
      mode: string;
      type: string;
      sha: string | null;
    }[] = diff.removed.map(({ path, mode }) => ({
      path,
      mode,
      type: "blob",
      sha: null,
    }));
    for (const e of diff.changed) {
      const created = await api("blobs", {
        content: await read(e),
        encoding: "base64",
      });
      if (created.sha !== e.sha) throw Error("Local blob changed");
      updates.push({ path: e.path, mode: e.mode, type: "blob", sha: e.sha });
    }
    const root = await api("trees", {
      base_tree: oid(parent.tree.sha),
      tree: updates,
    });
    const commit = await api("commits", {
      message,
      tree: oid(root.sha),
      parents: [base],
    });
    await check();
    const repositoryId = (await api("")).node_id;
    const result = await api("graphql", {
      query:
        "mutation($input:UpdateRefsInput!){updateRefs(input:$input){clientMutationId}}",
      variables: {
        input: {
          repositoryId,
          refUpdates: [
            {
              name: "refs/" + ref,
              beforeOid: oid(base),
              afterOid: oid(commit.sha),
              force: false,
            },
          ],
        },
      },
    });
    if (result.errors?.length || !result.data?.updateRefs)
      throw Error(
        "Atomic ref update rejected. Check the branch before retrying.",
      );
    return oid(commit.sha);
  }
  return { head, tree, blob, publish };
}
