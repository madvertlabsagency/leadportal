import { APP } from "@/config/app";
import { log } from "@/lib/log";
import { forbiddenHostMessage, isForbiddenHost } from "./policy";
import { ALLOW_ALL, DISALLOW_ALL, isAllowed, parseRobots, type RobotsRules } from "./robots";

/**
 * The only way connectors touch the network. It:
 *  * identifies the bot with a User-Agent that links to a page explaining it,
 *  * refuses platforms whose terms forbid automated access (see policy.ts), on every redirect hop too,
 *  * checks robots.txt before every page/feed fetch and redirect (official APIs opt out: their terms + rate-limit headers govern),
 *  * spaces requests to the same host (and honours Crawl-delay),
 *  * retries network errors, 429 and 5xx with exponential back-off + jitter (and Retry-After),
 *  * enforces a timeout, a response-size cap and the run's overall deadline.
 */

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly url: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export class ForbiddenHostError extends Error {
  constructor(readonly url: string) {
    super(forbiddenHostMessage(new URL(url).hostname));
    this.name = "ForbiddenHostError";
  }
}

export class RobotsDisallowedError extends Error {
  constructor(readonly url: string) {
    super(`robots.txt does not allow automated access to ${url}`);
    this.name = "RobotsDisallowedError";
  }
}

export type HttpResponse = {
  url: string;
  status: number;
  headers: Headers;
  text: string;
};

export type RequestOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** false only for official, authenticated APIs. */
  robots?: boolean;
  maxBytes?: number;
  /** Override the User-Agent (Reddit requires its own format). */
  userAgent?: string;
};

export type PoliteHttpOptions = {
  userAgent?: string;
  productToken?: string;
  timeoutMs?: number;
  retries?: number;
  minIntervalMs?: number;
  /** Absolute time (ms since epoch) after which no new request or retry starts. */
  deadline?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_REDIRECTS = 5;
const isRedirect = (status: number) => status >= 300 && status < 400 && status !== 304;
const MAX_CRAWL_DELAY_MS = 30_000;

export function botUserAgent(): string {
  const host =
    process.env.APP_URL?.replace(/^https?:\/\//, "").replace(/\/.*$/, "") ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    null;
  return host ? `${APP.botProductToken}/1.0 (+https://${host}/bot)` : APP.botUserAgent;
}

/** Retry-After as seconds or an HTTP date → milliseconds (capped). */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(Math.max(0, seconds * 1000), 60_000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.min(Math.max(0, date - now), 60_000) : null;
}

export class PoliteHttp {
  readonly userAgent: string;
  private readonly productToken: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly minIntervalMs: number;
  private readonly deadline: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly robotsCache = new Map<string, Promise<RobotsRules>>();
  private readonly lastRequestAt = new Map<string, number>();
  private readonly hostInterval = new Map<string, number>();
  requestCount = 0;

  constructor(options: PoliteHttpOptions = {}) {
    this.userAgent = options.userAgent ?? botUserAgent();
    this.productToken = options.productToken ?? APP.botProductToken;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retries = options.retries ?? 2;
    this.minIntervalMs = options.minIntervalMs ?? 1_000;
    this.deadline = options.deadline ?? Number.POSITIVE_INFINITY;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
  }

  private timeLeft(): number {
    return this.deadline - Date.now();
  }

  async robotsFor(origin: string): Promise<RobotsRules> {
    let pending = this.robotsCache.get(origin);
    if (!pending) {
      pending = this.loadRobots(origin);
      this.robotsCache.set(origin, pending);
    }
    return pending;
  }

  private async loadRobots(origin: string): Promise<RobotsRules> {
    try {
      // RFC 9309: follow up to five redirects; after that, treat robots.txt as unavailable (allow).
      let target = `${origin}/robots.txt`;
      let res: HttpResponse | null = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const next = new URL(target);
        if ((next.protocol !== "https:" && next.protocol !== "http:") || isForbiddenHost(next.hostname)) return DISALLOW_ALL;
        res = await this.send(target, { method: "GET", robots: false, maxBytes: 500_000 }, 1);
        const location = res.headers.get("location");
        if (!isRedirect(res.status) || !location) break;
        target = new URL(location, target).toString();
        res = null;
      }
      if (!res) return ALLOW_ALL;
      if (res.status >= 200 && res.status < 300) {
        const rules = parseRobots(res.text, this.productToken);
        if (rules.crawlDelaySeconds !== null) {
          this.hostInterval.set(new URL(origin).host, Math.min(rules.crawlDelaySeconds * 1000, MAX_CRAWL_DELAY_MS));
        }
        return rules;
      }
      // RFC 9309: 4xx means "no robots.txt" (allowed); 5xx means "assume disallowed for now".
      if (res.status >= 400 && res.status < 500) return ALLOW_ALL;
      return DISALLOW_ALL;
    } catch (err) {
      log.warn("http.robots_unreachable", { origin, error: err instanceof Error ? err.message : String(err) });
      return DISALLOW_ALL;
    }
  }

  async request(url: string, options: RequestOptions = {}): Promise<HttpResponse> {
    let current = url;
    let opts = options;
    // Redirects are followed by hand so every hop gets the same scheme, host-policy and robots.txt checks.
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const parsed = new URL(current);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new HttpError(`Unsupported URL scheme: ${parsed.protocol}`, null, current);
      }
      if (isForbiddenHost(parsed.hostname)) throw new ForbiddenHostError(current);
      if (opts.robots !== false) {
        const rules = await this.robotsFor(parsed.origin);
        if (!isAllowed(rules, parsed.pathname + parsed.search)) throw new RobotsDisallowedError(current);
      }
      const res = await this.send(current, opts, this.retries + 1);
      const location = res.headers.get("location");
      if (!isRedirect(res.status) || !location) return { ...res, url: current };
      current = new URL(location, current).toString();
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && opts.method === "POST")) {
        opts = { ...opts, method: "GET", body: undefined };
      }
    }
    throw new HttpError("Too many redirects", null, url);
  }

  get(url: string, options: Omit<RequestOptions, "method" | "body"> = {}): Promise<HttpResponse> {
    return this.request(url, { ...options, method: "GET" });
  }

  private async throttle(host: string) {
    const interval = Math.max(this.minIntervalMs, this.hostInterval.get(host) ?? 0);
    const last = this.lastRequestAt.get(host);
    if (last !== undefined) {
      const wait = last + interval - Date.now();
      if (wait > 0) {
        if (wait > this.timeLeft()) throw new HttpError("Run time limit reached (waiting for rate limit)", null, host);
        await this.sleep(wait);
      }
    }
    this.lastRequestAt.set(host, Date.now());
  }

  private async send(url: string, options: RequestOptions, attempts: number): Promise<HttpResponse> {
    const host = new URL(url).host;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (this.timeLeft() <= 1_000) throw new HttpError("Run time limit reached", null, url);
      await this.throttle(host);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, Math.max(1_000, this.timeLeft())));
      const started = Date.now();
      let retryDelay: number | null = null;
      try {
        this.requestCount++;
        const res = await this.fetchImpl(url, {
          method: options.method ?? "GET",
          body: options.body,
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": options.userAgent ?? this.userAgent,
            Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, application/json;q=0.9, text/*;q=0.8",
            ...options.headers,
          },
        });
        const declared = Number(res.headers.get("content-length") ?? "0");
        const maxBytes = options.maxBytes ?? 3_000_000;
        if (declared > maxBytes) throw new HttpError(`Response too large (${declared} bytes)`, res.status, url);
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength > maxBytes) throw new HttpError(`Response too large (${buffer.byteLength} bytes)`, res.status, url);
        const text = new TextDecoder("utf-8").decode(buffer);

        log.info("http.response", { host, status: res.status, ms: Date.now() - started, attempt });
        if (RETRYABLE.has(res.status) && attempt < attempts) {
          retryDelay = retryAfterMs(res.headers.get("retry-after"));
          lastError = new HttpError(`HTTP ${res.status}`, res.status, url);
        } else {
          return { url, status: res.status, headers: res.headers, text };
        }
      } catch (err) {
        if (err instanceof HttpError && err.status !== null) throw err; // too large: do not retry
        lastError = err;
        const reason = controller.signal.aborted ? "timeout" : err instanceof Error ? err.message : String(err);
        log.warn("http.error", { host, attempt, reason });
        if (attempt >= attempts) break;
      } finally {
        clearTimeout(timer);
      }

      const backoff = retryDelay ?? Math.round(500 * 2 ** (attempt - 1) * (0.75 + this.random() * 0.5));
      if (backoff >= this.timeLeft() - 1_000) break;
      await this.sleep(backoff);
    }

    if (lastError instanceof HttpError) throw lastError;
    const reason = lastError instanceof Error ? lastError.message : "request failed";
    throw new HttpError(`Could not reach ${host}: ${reason}`, null, url);
  }
}

/** Throws for non-2xx with a short, human-readable message (shown in the Source health error log). */
export function expectOk(res: HttpResponse, what: string): HttpResponse {
  if (res.status >= 200 && res.status < 300) return res;
  const hint =
    res.status === 401 || res.status === 403
      ? " (access denied — check the URL or credentials)"
      : res.status === 404
        ? " (not found — the feed may have been deleted)"
        : res.status === 429
          ? " (rate limited — we will try again on the next run)"
          : "";
  throw new HttpError(`${what} returned HTTP ${res.status}${hint}`, res.status, res.url);
}
