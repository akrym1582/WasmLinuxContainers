import assert from "node:assert/strict";
import test from "node:test";
import { projectEditorPath } from "../src/project-path.mjs";

test("only conservative relative project text paths can reach the editor", () => {
  for (const path of [
    "index.html",
    "src/App.jsx",
    "deps/Schema-v1.cs",
    "Dockerfile",
    "scripts/run.sh",
  ])
    assert.equal(projectEditorPath(path), true, path);
  for (const path of [
    "/etc/shadow",
    "../out.txt",
    ".git/config",
    "foo/.env",
    "src/../../foo.txt",
    "x/node_modules/foo.js",
    "bin/obj/secret.txt",
    "out/image.png",
    "C:\\notes.txt",
    "src//foo.md",
    "abc\nfile.md",
    "a/b/c/d/e/f/g/h/i.txt",
  ])
    assert.equal(projectEditorPath(path), false, path);
});
