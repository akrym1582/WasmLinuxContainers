import { readFileSync, writeFileSync } from "node:fs";
const base = new URL("./compose.yaml", import.meta.url);
const api = readFileSync(new URL("./api.sh", import.meta.url)).toString(
  "base64",
);
const command = [
  "busybox",
  "sh",
  "-ec",
  "mkdir -p /tmp/http/cgi-bin; echo " +
    api +
    " | base64 -d > /tmp/http/cgi-bin/api; chmod +x /tmp/http/cgi-bin/api; while true; do busybox nc -l -p 5000 -e /tmp/http/cgi-bin/api || sleep 1; done",
];
writeFileSync(
  new URL("./integration.yaml", import.meta.url),
  readFileSync(base, "utf8").replace(
    '["sleep", "1200"]',
    JSON.stringify(command),
  ),
  { flag: "wx" },
);
