// Google sometimes drops a connection or refuses a burst of requests (several workers
// reading scans at once, Gmail's per-minute quota). Wait and try again here, so that a
// tool doesn't fail for something that is over in a few seconds.
//
// A request that changes something (send a mail, create a draft) is only repeated when it
// certainly had no effect: Google refused it, or no connection was made. After a dropped
// connection it may have gone through, and repeating it could send a mail twice.

/** Waits between the attempts, in ms. Together they outlast a per-minute quota. */
const WAITS = [1_000, 4_000, 15_000, 45_000];
const LONGEST = 60_000;

export type RetryOptions = {
  /** Repeating the request does no harm: it only reads, or sets the same state again. */
  repeatable: boolean;
  /** For tests. */
  sleep?: (ms: number) => Promise<unknown>;
};

const NOT_CONNECTED = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/** fetch() hides the reason in `cause`, for several addresses in `cause.errors`. */
function notConnected(e: unknown): boolean {
  const cause = (e as { cause?: { code?: string; errors?: Array<{ code?: string }> } })?.cause;
  const all = cause?.errors?.length ? cause.errors : cause ? [cause] : [];
  return all.length > 0 && all.every((c) => NOT_CONNECTED.has(c.code ?? ""));
}

/** Refused for asking too fast. A used-up daily quota is not that: waiting a minute doesn't help. */
async function tooFast(r: Response): Promise<boolean> {
  if (r.status !== 429 && r.status !== 403) return false;
  const text = await r.clone().text().catch(() => "");
  if (/per day|daily|dailyLimitExceeded/i.test(text)) return false;
  return r.status === 429 || /per minute|rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(text);
}

const defaultSleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function withRetry(send: () => Promise<Response>, { repeatable, sleep = defaultSleep }: RetryOptions): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= WAITS.length;
    // Up to half as long again, so that parallel requests don't all come back at once.
    let wait = last ? 0 : WAITS[attempt] * (1 + Math.random() / 2);
    try {
      const r = await send();
      if (last || r.ok) return r;
      if (!(await tooFast(r)) && !(repeatable && [500, 502, 503, 504].includes(r.status))) return r;
      const asked = Number(r.headers.get("retry-after")) * 1000;
      if (asked > LONGEST) return r;
      if (asked > 0) wait = Math.max(wait, asked);
      await r.body?.cancel();
    } catch (e) {
      if (last || !(repeatable || notConnected(e))) throw e;
    }
    await sleep(Math.min(wait, LONGEST));
  }
}
