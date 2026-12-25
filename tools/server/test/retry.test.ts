import assert from "node:assert/strict";
import { test } from "node:test";
import { withRetry } from "../src/retry.ts";

const dropped = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
const offline = () => Object.assign(new TypeError("fetch failed"), { cause: { errors: [{ code: "ECONNREFUSED" }, { code: "ENETUNREACH" }] } });
const quota = (per: string) => new Response(`{"error":{"message":"Quota exceeded for quota metric 'Total Query Cost' and limit '${per} per user'"}}`, { status: 403 });

/** Answers in turn (the last one again and again); returns the outcome, the number of calls and the waits. */
async function run(repeatable: boolean, ...answers: Array<() => Response | Error>) {
  const waits: number[] = [];
  let calls = 0;
  const outcome = await withRetry(
    async () => {
      const a = answers[Math.min(calls++, answers.length - 1)]();
      if (a instanceof Error) throw a;
      return a;
    },
    { repeatable, sleep: async (ms) => waits.push(ms) },
  ).catch((e: Error) => e);
  return { outcome, status: outcome instanceof Response ? outcome.status : outcome.message, calls, waits };
}
const ok = () => new Response("fine");

test("reading goes on after a dropped connection, a server error or the per-minute quota", async () => {
  const r = await run(true, dropped, () => new Response("", { status: 503 }), () => quota("Units per minute"), ok);
  assert.deepEqual([r.status, r.calls], [200, 4]);
  assert.equal(await (r.outcome as Response).text(), "fine");
});

test("it gives up in the end, with the last answer still readable", async () => {
  const r = await run(true, () => quota("Units per minute"));
  assert.deepEqual([r.status, r.calls], [403, 5]);
  assert.match(await (r.outcome as Response).text(), /Quota exceeded/);
  assert.ok(r.waits.reduce((a, b) => a + b) > 60_000);
  assert.deepEqual([(await run(true, dropped)).status, (await run(true, dropped)).calls], ["fetch failed", 5]);
});

test("a change is never repeated when it may have gone through", async () => {
  assert.equal((await run(false, dropped, ok)).calls, 1);
  assert.equal((await run(false, () => new Response("", { status: 502 }), ok)).calls, 1);
  assert.equal((await run(false, offline, ok)).status, 200);
  assert.equal((await run(false, () => new Response("", { status: 429 }), ok)).status, 200);
});

test("no waiting where it doesn't help", async () => {
  assert.equal((await run(true, () => quota("Requests per day"), ok)).calls, 1);
  assert.equal((await run(true, () => new Response("insufficient scopes", { status: 403 }), ok)).calls, 1);
  assert.equal((await run(true, () => new Response("", { status: 404 }), ok)).calls, 1);
  assert.equal((await run(true, () => new Response("", { status: 429, headers: { "retry-after": "3600" } }), ok)).calls, 1);
  const r = await run(true, () => new Response("", { status: 429, headers: { "retry-after": "20" } }), ok);
  assert.ok(r.waits[0] >= 20_000);
});
