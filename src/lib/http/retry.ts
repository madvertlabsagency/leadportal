export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * fetch with a timeout and a few retries (network errors, 429 and 5xx), honouring Retry-After
 * up to a few seconds. Returns the last response, which may still be an error: check `ok`.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  opts: { attempts?: number; timeoutMs?: number; fetch?: FetchLike; sleep?: (ms: number) => Promise<void>; baseDelayMs?: number } = {},
): Promise<Response> {
  const attempts = opts.attempts ?? 3;
  const doFetch = opts.fetch ?? ((input, i) => fetch(input, i));
  const sleep = opts.sleep ?? defaultSleep;
  const base = opts.baseDelayMs ?? 400;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await doFetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
      if (!RETRYABLE.has(res.status) || attempt === attempts) return res;
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5_000) : base * 2 ** (attempt - 1) + Math.random() * 100);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await sleep(base * 2 ** (attempt - 1) + Math.random() * 100);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}
