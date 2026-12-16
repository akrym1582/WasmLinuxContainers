import { isAbsolute } from "node:path";
import { ports, resources } from "./launch";

export function dockerLaunchArgs(
  runner: string,
  root: string,
  disk: string,
  forwards: string[],
  allocation: ReturnType<typeof resources>,
) {
  if (![runner, root, disk].every(isAbsolute)) throw Error("Docker paths");
  const { cpus, memoryMiB } = resources(
    allocation.cpus,
    Math.max(allocation.memoryMiB, 2048),
  );
  // Never interpolate workspace paths or settings into a guest shell command.
  return [
    runner,
    root,
    disk,
    String(cpus),
    String(memoryMiB),
    ...ports(forwards),
  ];
}
