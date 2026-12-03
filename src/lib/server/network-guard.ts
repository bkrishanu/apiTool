import dns from "node:dns";
import net from "node:net";

/** Set FERRY_ALLOW_PRIVATE_NETWORKS=true to allow localhost / private ranges (local development only). */
export function privateNetworksAllowed(): boolean {
  return process.env.FERRY_ALLOW_PRIVATE_NETWORKS === "true";
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (cloud metadata endpoints live here)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function isBlockedV4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  return V4_BLOCKS.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) === (ipv4ToInt(base) & mask);
  });
}

function isBlockedV6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::" || lower === "::1") return true;
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isBlockedV4(mapped[1]);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(lower)) return true; // mapped, hex form — be conservative
  if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true; // unique local fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true; // link-local fe80::/10
  if (/^ff[0-9a-f]{2}:/.test(lower)) return true; // multicast
  if (lower.startsWith("64:ff9b:")) return true; // NAT64 can reach IPv4 private space
  return false;
}

export function isBlockedAddress(ip: string): boolean {
  const family = net.isIP(ip.replace(/^\[|\]$/g, ""));
  if (family === 4) return isBlockedV4(ip);
  if (family === 6) return isBlockedV6(ip);
  return true;
}

export class BlockedHostError extends Error {
  code = "BLOCKED_HOST";
}

/** Validate the literal host part of a URL (DNS names are checked at connect time by `guardedLookup`). */
export function assertAllowedUrl(url: URL): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedHostError(`Only http and https URLs are supported (got ${url.protocol}).`);
  if (privateNetworksAllowed()) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new BlockedHostError(`Requests to ${host} are blocked: the proxy does not call local or internal hosts.`);
  }
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new BlockedHostError(`Requests to ${host} are blocked: private, loopback and link-local addresses are not allowed.`);
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/**
 * DNS lookup used by the outbound HTTP agent. Every resolved address is checked, which also
 * protects against DNS-rebinding (the check happens on the address actually connected to).
 */
export function guardedLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as dns.LookupAddress[];
    if (!privateNetworksAllowed()) {
      const bad = list.find((a) => isBlockedAddress(a.address));
      if (bad) {
        const e = new BlockedHostError(
          `${hostname} resolves to a private or internal address (${bad.address}); the proxy blocks these.`,
        ) as NodeJS.ErrnoException & BlockedHostError;
        return callback(e, "");
      }
    }
    if (options.all) return callback(null, list);
    const first = list[0];
    if (!first) return callback(Object.assign(new Error(`No addresses for ${hostname}`), { code: "ENOTFOUND" }), "");
    callback(null, first.address, first.family);
  });
}
