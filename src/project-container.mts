import { randomUUID } from "node:crypto";
import type { KernelHandle } from "unkernel/node";
import type { ProjectPlan } from "./project-plan.mjs";

type Executor = Pick<KernelHandle, "exec">;
const confinement = [
  "--user",
  "1000:1000",
  "--read-only",
  "--cap-drop",
  "ALL",
  "--security-opt",
  "no-new-privileges",
];

export function projectDockerArgs(
  name: string,
  imageID: string,
  plan: ProjectPlan,
  writable: boolean,
) {
  const [port] = plan.forwardPorts;
  return [
    "run",
    "--rm",
    "--detach",
    "--name",
    name,
    "--pull",
    "never",
    "--platform",
    "linux/arm64",
    ...confinement,
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=192m",
    "--mount",
    `type=bind,source=/work,target=${plan.workspaceFolder},bind-recursive=disabled${writable ? "" : ",readonly"}`,
    "--workdir",
    plan.workspaceFolder,
    "--env",
    "HOME=/tmp",
    "--network",
    "bridge",
    ...(port === undefined
      ? []
      : ["--publish", `127.0.0.1:${port}:${port}/tcp`]),
    "--entrypoint",
    "/bin/sleep",
    imageID,
    "infinity",
  ];
}

export async function startProjectContainer(
  vm: Executor,
  plan: ProjectPlan,
  write: boolean,
) {
  const name = "wlc-project-" + randomUUID();
  const config = "/run/" + name;
  const checked = async (command: string, args: string[], timeout = 15_000) => {
    const result = await vm.exec(command, args, {
      user: "root",
      maxBuffer: 128 * 1024,
      signal: AbortSignal.timeout(timeout),
    });
    if (result.exitCode !== 0)
      throw Error(
        "Dev Container command failed (" +
          (result.exitCode ?? result.signal) +
          "): " +
          result.stderr.trim().slice(-2048),
      );
    return result.stdout.trim();
  };
  const docker = (args: string[], timeout?: number) =>
    checked(
      "/usr/bin/docker",
      ["--config", config, "--host", "unix:///run/docker.sock", ...args],
      timeout,
    );
  await checked("/usr/bin/mkdir", ["-m", "0700", "--", config]);
  const dispose = async () => {
    await docker(["rm", "-f", name], 4000).catch(() => {});
    await checked("/usr/bin/rmdir", ["--", config], 4000).catch(() => {});
  };
  try {
    await docker(["pull", "--platform", "linux/arm64", plan.image], 180_000);
    const image = await docker([
      "image",
      "inspect",
      "--format",
      "{{.Id}} {{.Os}}/{{.Architecture}}",
      plan.image,
    ]);
    const imageID = /^(sha256:[a-f0-9]{64}) linux\/arm64$/u.exec(image)?.[1];
    if (!imageID) throw Error("Expected Linux ARM64 image");
    if (!["1000", "1000:1000"].includes(plan.remoteUser))
      await docker([
        "run",
        "--rm",
        "--pull",
        "never",
        "--network",
        "none",
        ...confinement,
        "--entrypoint",
        "/bin/sh",
        imageID,
        "-ec",
        '[ "$(id -u "$1")" = 1000 ] && [ "$(id -g "$1")" = 1000 ]',
        "wlc",
        plan.remoteUser,
      ]);
    await docker(projectDockerArgs(name, imageID, plan, write), 30_000);
    await docker([
      "exec",
      "--user",
      "1000:1000",
      name,
      "/bin/sh",
      "-ec",
      '[ "$(id -u)" = 1000 ] && [ "$(id -g)" = 1000 ] && test -r .',
    ]);
    return { name, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
