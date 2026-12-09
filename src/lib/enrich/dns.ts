import "server-only";
import { promises as dns } from "node:dns";

/**
 * DNS checks used by enrichment. MX lookups only ask "does this domain accept email?". We never
 * connect to a mail server or probe individual mailboxes.
 */

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA", "ESERVFAIL_NX", "NXDOMAIN"]);

export function createDnsChecks(timeoutMs = 2_500) {
  const hosts = new Map<string, Promise<boolean>>();
  const mx = new Map<string, Promise<"valid" | "none" | "unknown">>();

  return {
    hostResolves(host: string): Promise<boolean> {
      let pending = hosts.get(host);
      if (!pending) {
        pending = withTimeout(dns.lookup(host), timeoutMs).then(
          () => true,
          () => false,
        );
        hosts.set(host, pending);
      }
      return pending;
    },
    mx(domain: string): Promise<"valid" | "none" | "unknown"> {
      let pending = mx.get(domain);
      if (!pending) {
        pending = withTimeout(dns.resolveMx(domain), timeoutMs).then(
          // RFC 7505: a single "." exchange means the domain accepts no mail.
          (records) => (records.some((r) => r.exchange && r.exchange !== ".") ? "valid" : "none"),
          (err: { code?: string }) => (err?.code && NOT_FOUND.has(err.code) ? "none" : "unknown"),
        );
        mx.set(domain, pending);
      }
      return pending;
    },
  };
}
