import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("packaged browser Roslyn resolves conditional and unsaved members of a project reference", async ({
  page,
}) => {
  const dir = process.env.WLC_TEST_ROSLYN_REF;
  test.skip(
    !dir || !process.env.WLC_TEST_PACKAGED_EXTENSION,
    "Requires a packaged build and net10.0 reference directory",
  );
  const runtime = await readFile(join(dir, "System.Runtime.dll"));
  const source =
    "public class Invoice { public static int Total => 5;\n#if PREMIUM\n public static int PremiumRate => 8;\n#endif\n}";
  const entry = "class App { int x = Invoice.To; }";
  const parts = [runtime, Buffer.from(source), Buffer.from(entry)];
  const frame = Buffer.concat(
    parts.flatMap((b) => {
      const length = Buffer.alloc(4);
      length.writeUInt32LE(b.length);
      return [length, b];
    }),
  );
  await page.goto("/linux.mjs");
  for (const defines of ["DEBUG", "DEBUG;PREMIUM"]) {
    const results = await page.evaluate(
      async ({ defines, frame, entry, source }) => {
        const worker = new Worker("/roslyn-worker.mjs", { type: "module" });
        const call = (q) =>
          new Promise((resolve, reject) => {
            worker.onerror = () => reject(Error("Worker failed"));
            worker.onmessage = ({ data }) =>
              data.error ? reject(Error(data.error)) : resolve(data);
            if (q) worker.postMessage(q);
          });
        try {
          if (!(await call()).ready) throw Error("runtime unavailable");
          const project = { defines, library: true, references: [0] };
          const graph = {
            count: 1,
            projects: [
              {
                ...project,
                name: "Billing",
                sources: ["/Invoice.cs"],
                dependencies: [],
              },
              {
                ...project,
                name: "Api",
                sources: ["/Program.cs"],
                dependencies: [0],
              },
            ],
          };
          if (
            !(await call({ graph, bytes: Uint8Array.fromBase64(frame) })).loaded
          )
            throw Error("metadata unavailable");
          const items = [];
          for (const [id, text] of [
            "Invoice.To",
            "Invoice.Pre",
            "Invoice.Unsa",
            "string.Unsa",
          ].entries()) {
            const code = entry.replace("Invoice.To", text);
            const buffers = {
              "/Program.cs": code,
              "/Invoice.cs": source.replace("Total", "UnsavedMarker"),
            };
            if (id < 2) delete buffers["/Invoice.cs"];
            items.push(
              (
                await call({
                  id,
                  path: "/Program.cs",
                  buffers,
                  offset: code.indexOf(text) + text.length,
                })
              ).items,
            );
          }
          return items;
        } finally {
          worker.terminate();
        }
      },
      { defines, entry, source, frame: frame.toString("base64") },
    );
    expect(results).toEqual([
      ["Total"],
      defines.includes("PREMIUM") ? ["PremiumRate"] : [],
      ["UnsavedMarker"],
      [],
    ]);
  }
});
