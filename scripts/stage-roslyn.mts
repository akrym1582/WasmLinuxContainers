import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Keep local compiler outputs and prior build debris out of the payload.
export async function stageRoslyn(root: string, stage: string, app: string) {
  const cwd = resolve(stage, ".members");
  await mkdir(cwd);
  for (const file of [
    "global.json",
    "BrowserMembers.csproj",
    "Program.cs",
    "packages.lock.json",
  ])
    await cp(resolve(root, "web/roslyn", file), resolve(cwd, file));
  function run(exe: string, args: string[]) {
    const result = spawnSync(exe, args, { cwd, stdio: "inherit" });
    if (result.status !== 0)
      throw Error(
        "Browser completion build failed. Use the pinned .NET SDK 10.0.405.",
      );
  }
  let exe = "dotnet";
  if (
    spawnSync(exe, ["--version"], { cwd, encoding: "utf8" }).stdout?.trim() !==
    "10.0.405"
  ) {
    if (
      !process.env.GITHUB_ACTIONS ||
      process.platform !== "linux" ||
      process.arch !== "x64"
    )
      throw Error("Install .NET SDK 10.0.405 to build the combined VSIX.");
    // Hosted Ubuntu images do not necessarily carry this servicing version.
    const archive = resolve(cwd, "sdk.tgz");
    run("curl", [
      "-fsSL",
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
      "--retry",
      "3",
      "--max-filesize",
      "260000000",
      "-o",
      archive,
      "https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-x64.tar.gz",
    ]);
    if (
      createHash("sha512")
        .update(await readFile(archive))
        .digest("hex") !==
      "04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5"
    )
      throw Error("SDK checksum mismatch");
    const sdk = resolve(stage, ".dotnet");
    await mkdir(sdk);
    run("tar", ["-xzf", archive, "-C", sdk]);
    exe = resolve(sdk, "dotnet");
  }
  run(exe, [
    "restore",
    "--locked-mode",
    "--source",
    "https://api.nuget.org/v3/index.json",
  ]);
  const assets = JSON.parse(
    await readFile(resolve(cwd, "obj/project.assets.json"), "utf8"),
  );
  const cache = Object.keys(assets.packageFolders)[0];
  const runtime = resolve(
    cache,
    "microsoft.netcore.app.runtime.mono.browser-wasm/10.0.16",
  );
  const archive = await readFile(
    resolve(
      runtime,
      "microsoft.netcore.app.runtime.mono.browser-wasm.10.0.16.nupkg",
    ),
  );
  if (
    createHash("sha512").update(archive).digest("base64") !==
    "tFFzSps/brOJzoVRiuFCmI4Hc8dM2ak0LFn7VwSlFwKj3MYdXpe/gWrxWg3l8GnkNdjaSnSWrTW+ez80X+sSRQ=="
  )
    throw Error("Browser runtime checksum mismatch");
  run(exe, ["build", "-c", "Release", "--no-restore"]);
  const dest = resolve(app, "roslyn");
  await cp(resolve(cwd, "bin/Release/net10.0/wwwroot/_framework"), dest, {
    recursive: true,
    filter: (p) => !p.endsWith(".gz") && !p.endsWith(".map"),
  });
  for (const name of ["LICENSE.TXT", "THIRD-PARTY-NOTICES.TXT"])
    await cp(resolve(runtime, name), resolve(dest, name));
  await cp(
    resolve(
      cache,
      "microsoft.net.sdk.webassembly.pack/10.0.16/THIRD-PARTY-NOTICES.TXT",
    ),
    resolve(dest, "SDK-NOTICES.TXT"),
  );
  for (const name of ["common", "csharp"])
    await cp(
      resolve(
        cache,
        "microsoft.codeanalysis." + name + "/5.0.0/ThirdPartyNotices.rtf",
      ),
      resolve(dest, name + "-notices.rtf"),
    );
  await cp(resolve(root, "web/roslyn/notices"), resolve(dest, "notices"), {
    recursive: true,
  });
}
