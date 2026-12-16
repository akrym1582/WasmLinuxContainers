import { resolve4 } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { domainToASCII } from "node:url";

// IPv4 only. Reject special-use destinations before establishing any socket.
const nonPublic = new BlockList();
for (const [ip, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.31.196.0", 24],
  ["192.52.193.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["192.175.48.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  nonPublic.addSubnet(ip, prefix, "ipv4");

const lanRanges = new BlockList();
lanRanges.addSubnet("10.0.0.0", 8, "ipv4");
lanRanges.addSubnet("172.16.0.0", 12, "ipv4");
lanRanges.addSubnet("192.168.0.0", 16, "ipv4");

export function isLanAddress(raw) {
  return (
    typeof raw === "string" && isIP(raw) === 4 && lanRanges.check(raw, "ipv4")
  );
}

export function lanEnabled(value) {
  if (value === undefined || value === "1") return true;
  if (value === "0") return false;
  throw new Error("WLC_RELAY_LAN must be 0 (off) or 1 (on).");
}

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const reserved =
  /(?:^|\.)(?:localhost|local|internal|lan|home|invalid|test|onion|alt|home\.arpa)$/u;

export function canonicalHost(raw) {
  if (
    typeof raw !== "string" ||
    raw.length > 253 ||
    !/^[a-z0-9.-]+$/iu.test(raw)
  )
    return null;
  const host = domainToASCII(raw).replace(/\.$/u, "").toLowerCase();
  const parts = host.split(".");
  if (
    parts.length < 2 ||
    !parts.every((x) => label.test(x)) ||
    !/^[a-z]/u.test(parts.at(-1)) ||
    isIP(host) ||
    reserved.test(host)
  )
    return null;
  return host;
}

// npm, the Docker Hub pull endpoints, and the primary HTTPS Git hosts. Use
// exact names: provider APIs, legacy hosts, and sign-in/SSH are separate.
export const DEFAULT_RELAY_HOSTS = Object.freeze([
  "registry.npmjs.org",
  "registry-1.docker.io",
  "auth.docker.io",
  "production.cloudfront.docker.com",
  "docker-images-prod.s3.dualstack.us-east-1.amazonaws.com",
  "docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com",
  "github.com",
  "dev.azure.com",
]);

export function parseAllowList(value) {
  if (value === undefined)
    return { mode: "restricted", entries: [...DEFAULT_RELAY_HOSTS] };
  if (!value?.trim()) return null;
  const inputs = value.split(",").map((x) => x.trim());
  if (inputs.length === 1 && inputs[0] === "*")
    return { mode: "public", entries: ["*"] };
  const entries = inputs.map((entry) => {
    const suffix = entry.startsWith("*.");
    const host = canonicalHost(suffix ? entry.slice(2) : entry);
    if (!host)
      throw new Error(
        "Invalid WLC_RELAY_ALLOW entry. Use exact domains, *.domain, or * alone.",
      );
    return suffix ? `*.${host}` : host;
  });
  return { mode: "restricted", entries: [...new Set(entries)] };
}

export function hostAllowed(policy, host) {
  return (
    !!host &&
    !!policy &&
    (policy.mode === "public" ||
      policy.entries.some((value) =>
        value.startsWith("*.") ? host.endsWith(value.slice(1)) : host === value,
      ))
  );
}

export async function destination(policy, raw, port, resolve = resolve4) {
  if (!policy || !Number.isInteger(port) || port < 1 || port > 65535)
    return null;
  // This exception applies only to a literal RFC1918 address. Names whose
  // DNS resolves into a private network still fail the public-DNS check.
  if (isLanAddress(raw)) return policy.lan === true ? raw : null;
  const host = canonicalHost(raw);
  if ((port !== 80 && port !== 443) || !hostAllowed(policy, host)) return null;
  const answers = await resolve(host + ".");
  if (
    !answers.length ||
    answers.some((ip) => isIP(ip) !== 4 || nonPublic.check(ip, "ipv4"))
  )
    return null;
  // Connect to this exact vetted IP instead of passing the name to net.connect.
  return answers[0];
}
