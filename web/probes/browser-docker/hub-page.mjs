const sdk = await import("/runtime/web.mjs");
const settings = await (
  await fetch("/__wlc/egress", { cache: "no-store" })
).json();
if (settings.mode !== "restricted" || settings.entries.includes("*")) {
  throw Error("The Docker Hub proof requires a restricted outbound relay.");
}
const url = new URL(settings.path, location.href);
url.protocol = "ws:";
window.sdk = sdk;
window.vm = await sdk.createKernel({
  worker: true,
  cpus: 1,
  memoryMiB: 2048,
  distro: location.origin + "/debian.erofs",
  disks: [
    {
      kind: "data",
      template: "bundled",
      backend: "opfs",
      name: "docker-hub-probe",
    },
  ],
  net: { kind: "net", backend: { kind: "wisp", servers: url.href } },
  log: (message) => console.log("kernel", message),
});
