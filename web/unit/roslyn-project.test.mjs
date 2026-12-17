import { test } from "node:test";
import assert from "node:assert/strict";
import { projectInputs, resolveProject } from "../src/roslyn-project.mjs";
import { WORKSPACE as root } from "../src/linux.mjs";
const app = root + "/Web API/App.csproj",
  lib = root + "/契約/Model.csproj",
  runtime = "/home/user/.wlc-dotnet/10.0.405/packs/sdk/ref/System.Runtime.dll";
function inputs(isApp = true) {
  const path = isApp ? app : lib;
  return {
    Properties: {
      TargetFramework: "net10.0",
      LangVersion: "14.0",
      OutputType: isApp ? "Exe" : "Library",
      AssemblyName: isApp ? "App" : "Model",
      DefineConstants: "DEBUG;NET10_0;PREMIUM",
    },
    Items: {
      Compile: [
        { FullPath: path + ".cs" },
        { FullPath: path + ".GlobalUsings.g.cs" },
      ],
      ReferencePath: [{ FullPath: "/wrong/bin/System.Runtime.dll" }],
      ReferencePathWithRefAssemblies: [
        { FullPath: runtime },
        ...(isApp
          ? [
              {
                ReferenceSourceTarget: "ProjectReference",
                NearestTargetFramework: "net10.0",
                MSBuildSourceProjectFile: lib,
              },
            ]
          : []),
      ],
      ProjectReference: isApp ? [{ FullPath: lib }] : [],
    },
  };
}
test("design-time graph keeps compiler defines, generated sources and dependency order, never bin or pre-substitution ReferencePath", async () => {
  let model,
    files,
    removed = 0;
  const vm = {
    async exec(cmd, args, options) {
      let stdout = "";
      if (cmd === "mktemp") stdout = "/tmp/wlc-model.0123456789";
      else if (cmd === "dotnet") {
        assert.ok(
          args.includes(
            "-getItem:Compile,ReferencePathWithRefAssemblies,ProjectReference",
          ),
        );
        assert.ok(args.includes("-p:SkipCompilerExecution=true"));
        model = inputs(args[1] === app);
      } else if (cmd === "head") stdout = JSON.stringify(model);
      else if (cmd === "rm") removed++;
      else if (cmd === "perl") {
        files = options.input.trim().split("\n");
        stdout = "AAAAAA==";
      } else assert.fail(cmd);
      return { exitCode: 0, stdout };
    },
  };
  const {
    graph: {
      count,
      projects: [a, b],
    },
  } = await resolveProject(vm, app, {});
  assert.equal(count, 1);
  assert.equal(removed, 2);
  assert.deepEqual(files, [
    runtime,
    lib + ".cs",
    lib + ".GlobalUsings.g.cs",
    app + ".cs",
    app + ".GlobalUsings.g.cs",
  ]);
  assert.deepEqual(b.dependencies, [0]);
  assert.equal(a.defines, "DEBUG;NET10_0;PREMIUM");
});
test("incomplete, ambiguous and unsafe compiler inputs fail closed", () => {
  for (const change of [
    (p) => (p.Properties.TargetFramework = "net9.0"),
    (p) => (p.Items.Compile[0].FullPath = root + "/../x.cs"),
    (p) => (p.Items.Compile[0].FullPath = root + "/x\n/etc/y.cs"),
    (p) => p.Items.ReferencePathWithRefAssemblies.pop(),
    (p) =>
      (p.Items.ReferencePathWithRefAssemblies[0].FullPath =
        "/tmp/System.Runtime.dll"),
    (p) => (p.Items.ReferencePathWithRefAssemblies[0].Aliases = "alias"),
    (p) =>
      (p.Items.ReferencePathWithRefAssemblies[1].NearestTargetFramework =
        "net8.0"),
    (p) => delete p.Items.ReferencePathWithRefAssemblies,
  ]) {
    const p = inputs();
    change(p);
    assert.throws(() => projectInputs(app, p));
  }
});
