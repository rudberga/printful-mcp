import test from "node:test";
import assert from "node:assert/strict";
import { get, PrintfulError } from "../dist/client.js";

const realSetTimeout = globalThis.setTimeout;
const encoder = new TextEncoder();

function fakeFetch(t, implementation) {
  const original = process.env.PRINTFUL_TOKEN;
  process.env.PRINTFUL_TOKEN = "local-test-token";
  t.after(() => {
    if (original === undefined) delete process.env.PRINTFUL_TOKEN;
    else process.env.PRINTFUL_TOKEN = original;
  });
  return t.mock.method(globalThis, "fetch", implementation);
}

test("reads streamed JSON and preserves split UTF-8 characters", async (t) => {
  const bytes = encoder.encode(JSON.stringify({ result: "日本" }));
  // Cut inside the first multibyte character.
  const split = bytes.indexOf(0xe6) + 1;
  assert.ok(split > 1);
  fakeFetch(t, async (url, options) => {
    assert.equal(url.origin, "https://api.printful.com");
    assert.equal(url.pathname, "/orders");
    assert.equal(url.searchParams.get("limit"), "2");
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, split));
        controller.enqueue(bytes.slice(split));
        controller.close();
      },
    }));
  });
  assert.equal(await get("/orders", { query: { limit: 2 } }), "日本");
});

test("counts bytes rather than characters and cancels an oversized stream", async (t) => {
  let cancelled = false;
  let pulls = 0;
  // 900,000 bytes but only 300,000 JS characters per chunk.
  const chunk = encoder.encode("あ".repeat(300_000));
  fakeFetch(t, async () => new Response(new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(chunk);
      // A finite fallback to ensure a regression cannot consume memory forever.
      if (pulls === 10) controller.close();
    },
    cancel() {
      cancelled = true;
    },
  })));
  await assert.rejects(get("/orders"), (error) =>
    error instanceof PrintfulError && /exceeded 2000000 bytes/.test(error.message)
  );
  assert.equal(cancelled, true);
  assert.ok(pulls < 10, "must stop before downloading the entire response");
});

test("keeps the deadline active while the response body is stalled", { timeout: 1500 }, async (t) => {
  // Shorten only the production deadline so no real 15-second wait is needed.
  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) =>
    realSetTimeout(callback, ms === 15_000 ? 10 : ms, ...args)
  );
  let receivedHeaders = false;
  fakeFetch(t, async (_url, { signal }) => {
    const response = new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        controller.enqueue(encoder.encode('{"result":'));
      },
    }));
    receivedHeaders = true;
    return response;
  });
  await assert.rejects(get("/orders"), /timed out/);
  assert.equal(receivedHeaders, true);
});

test("cancels rate-limited bodies and falls back to backoff without Retry-After", async (t) => {
  let cancelled = 0;
  const delays = [];
  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) => {
    if (ms !== 15_000) delays.push(ms);
    return realSetTimeout(callback, ms === 15_000 ? ms : 0, ...args);
  });
  let calls = 0;
  fakeFetch(t, async () => {
    if (++calls < 3) {
      return new Response(new ReadableStream({
        cancel() { cancelled++; },
      }), { status: 429 });
    }
    return Response.json({ result: ["ok"] });
  });
  assert.deepEqual(await get("/orders"), ["ok"]);
  assert.equal(cancelled, 2);
  assert.deepEqual(delays, [1000, 2000]);
});

test("caps and honors Retry-After seconds and HTTP dates", async (t) => {
  const delays = [];
  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) => {
    if (ms !== 15_000) delays.push(ms);
    return realSetTimeout(callback, ms === 15_000 ? ms : 0, ...args);
  });
  const values = ["120", new Date(Date.now() - 1000).toUTCString()];
  fakeFetch(t, async () => values.length
    ? new Response(null, { status: 429, headers: { "retry-after": values.shift() } })
    : Response.json({ result: "ok" }));
  assert.equal(await get("/orders"), "ok");
  assert.deepEqual(delays, [10_000, 0]);
});

test("does not echo non-JSON response content in errors", async (t) => {
  fakeFetch(t, async () => new Response("private upstream response", { status: 502 }));
  await assert.rejects(get("/orders"), (error) =>
    /non-JSON/.test(error.message) && !error.message.includes("private upstream response")
  );
});
