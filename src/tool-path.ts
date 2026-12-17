export const workspace = "/home/user/workspace";
function safe(path: string) {
  return (
    path.startsWith("/") &&
    !/[\\\p{Cc}]/u.test(path) &&
    path
      .slice(1)
      .split("/")
      .every((s) => s && s !== "." && s !== "..")
  );
}
export function guestFile(path: string) {
  if (!safe(path)) throw Error("Outside Debian workspace");
  return (
    "file://" + workspace + path.split("/").map(encodeURIComponent).join("/")
  );
}
export function virtualFile(file: string) {
  try {
    if (file.startsWith("file:")) {
      if (
        !file.startsWith("file:///") ||
        /[?#]/.test(file) ||
        /%2f/i.test(file)
      )
        return;
      file = decodeURIComponent(file.slice(7));
    }
    if (!file.startsWith(workspace + "/")) return;
    const path = file.slice(workspace.length);
    return safe(path) ? path : undefined;
  } catch {
    return;
  }
}
export function problem(line: string) {
  const m =
    /^(.+?)\((\d+),(\d+)(?:,\d+,\d+)?\):\s*(error|warning) (\w+): (.+)/i.exec(
      line,
    );
  if (!m) return;
  const path = virtualFile(m[1]);
  if (path)
    return {
      path,
      line: Number(m[2]) - 1,
      column: Number(m[3]) - 1,
      error: m[4] === "error",
      message: m[5] + ": " + m[6],
    };
}
