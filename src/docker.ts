import { isAbsolute } from "node:path";
import { ports, resources } from "./launch";

export function dockerLaunchArgs(
  runner: string,
  root: string,
  disk: string,
  forwards: string[],
  allocation: ReturnType<typeof resources>,
  project?: { config: string; write: boolean },
) {
  if (![runner, root, disk].every(isAbsolute)) throw Error("Docker paths");
  const { cpus, memoryMiB } = resources(
    allocation.cpus,
    Math.max(allocation.memoryMiB, 2048),
  );
  if (project && forwards.length) throw Error("Project mode port options");
  // Never interpolate workspace paths or settings into a guest shell command.
  return [
    runner,
    root,
    disk,
    String(cpus),
    String(memoryMiB),
    ...(project
      ? [
          "--project",
          project.config,
          ...(project.write ? ["--project-write"] : []),
        ]
      : ports(forwards)),
  ];
}
