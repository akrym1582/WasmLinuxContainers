const extensions =
  /\.(?:c|cpp|cs|css|go|h|hpp|html|java|js|json|jsonc|jsx|md|mjs|py|rs|sh|sql|svg|toml|ts|tsx|txt|xml|ya?ml)$/iu;
const fileNames = new Set(["Dockerfile", "Makefile", "README", "LICENSE"]);
const excluded = new Set([
  "node_modules",
  "dist",
  "build",
  "bin",
  "obj",
  "vendor",
]);
export const projectNamePart = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/u;

export function projectEditorPath(path) {
  if (typeof path !== "string" || path.length > 512) return false;
  const segments = path.split("/");
  if (
    segments.length > 8 ||
    segments.some(
      (segment) => !projectNamePart.test(segment) || excluded.has(segment),
    )
  )
    return false;
  const base = segments.at(-1);
  return fileNames.has(base) || extensions.test(base);
}
