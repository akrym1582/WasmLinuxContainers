import { createKernel, MemoryFs } from "/runtime/web.mjs";
const vm = await createKernel({
  worker: true,
  cpus: 1,
  memoryMiB: 2048,
  distro: location.origin + "/debian.erofs",
  disks: [
    {
      kind: "data",
      template: "bundled",
      backend: "opfs",
      name: "docker-probe",
    },
  ],
  log: (m) => console.log("kernel", m),
});
window.vm = vm;
window.MemoryFs = MemoryFs;
