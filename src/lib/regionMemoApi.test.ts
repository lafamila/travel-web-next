import assert from "node:assert/strict";
import test from "node:test";

// Node executes this file directly with --experimental-strip-types.
// @ts-expect-error TypeScript source extension is intentional for the test runner.
import { connectRegionMemo, createRegionMemoAdapter, detachRegionMemo, getRegionMemoBinding, getRegionMemoImageUrl, RegionMemoRequestError } from "./regionMemoApi.ts";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("registration uses the literal same-origin region route and mutation marker", async (t) => {
  const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push([input, init]);
    return jsonResponse({ connected: true, linkId: "link-1" });
  });

  const result = await connectRegionMemo("kr/seoul 한강", "tmlk_secret", new AbortController().signal);

  assert.deepEqual(result, { connected: true, linkId: "link-1" });
  assert.equal(calls[0][0], "/api/regions/kr%2Fseoul%20%ED%95%9C%EA%B0%95/todo-memo/binding");
  assert.equal(calls[0][1]?.credentials, "same-origin");
  assert.equal(new Headers(calls[0][1]?.headers).get("X-Travel-Memo"), "1");
  assert.deepEqual(JSON.parse(String(calls[0][1]?.body)), { key: "tmlk_secret" });
});

test("binding lookup has no link query or mutation marker", async (t) => {
  let url: RequestInfo | URL | undefined;
  let init: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, nextInit?: RequestInit) => {
    url = input;
    init = nextInit;
    return jsonResponse({ connected: false });
  });

  await getRegionMemoBinding("region-a", new AbortController().signal);

  assert.equal(url, "/api/regions/region-a/todo-memo/binding");
  assert.equal(init?.method, "GET");
  assert.equal(new Headers(init?.headers).has("X-Travel-Memo"), false);
});

test("detach marks the mutation and accepts an empty response", async (t) => {
  let url: RequestInfo | URL | undefined;
  let init: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, nextInit?: RequestInit) => {
    url = input;
    init = nextInit;
    return new Response(null, { status: 204 });
  });

  await detachRegionMemo("region-a", "link/current", new AbortController().signal);

  assert.equal(url, "/api/regions/region-a/todo-memo/binding?linkId=link%2Fcurrent");
  assert.equal(init?.method, "DELETE");
  assert.equal(new Headers(init?.headers).get("X-Travel-Memo"), "1");
});

test("save sends CAS input and returns the authoritative PUT document", async (t) => {
  const methods: string[] = [];
  const urls: Array<RequestInfo | URL> = [];
  const states: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(input);
    methods.push(init?.method ?? "GET");
    assert.equal(new Headers(init?.headers).get("X-Travel-Memo"), "1");
    return jsonResponse({ id: "memo-1", title: "Trip", content: "authoritative", revision: "r2" });
  });
  const adapter = createRegionMemoAdapter("region-a", "link-1", (state) => states.push(state));

  const document = await adapter.save({ content: "draft", baseRevision: "r1" }, new AbortController().signal);

  assert.deepEqual(methods, ["PUT"]);
  assert.deepEqual(urls, [
    "/api/regions/region-a/todo-memo?linkId=link-1",
  ]);
  assert.equal(document.content, "authoritative");
  assert.deepEqual(states, ["healthy"]);
});

test("content load pins linkId without a mutation marker", async (t) => {
  let url: RequestInfo | URL | undefined;
  let init: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, nextInit?: RequestInit) => {
    url = input;
    init = nextInit;
    return jsonResponse({ id: "memo-1", title: "Trip", content: "saved", revision: "r2" });
  });
  const adapter = createRegionMemoAdapter("region-a", "link/current");

  await adapter.load(new AbortController().signal);

  assert.equal(url, "/api/regions/region-a/todo-memo?linkId=link%2Fcurrent");
  assert.equal(init?.method, "GET");
  assert.equal(new Headers(init?.headers).has("X-Travel-Memo"), false);
});

test("revoked access is explicit and reports a reconnectable state", async (t) => {
  const states: string[] = [];
  t.mock.method(globalThis, "fetch", async () => jsonResponse({
    detail: { code: "todo_memo_request_failed" },
  }, 404));
  const adapter = createRegionMemoAdapter("region-a", "link-1", (state) => states.push(state));

  await assert.rejects(
    adapter.load(new AbortController().signal),
    (error: unknown) => error instanceof RegionMemoRequestError
      && error.status === 404
      && error.message.includes("철회"),
  );
  assert.deepEqual(states, ["revoked"]);
});

test("a Travel session 401 prompts login without classifying the binding as revoked", async (t) => {
  const states: string[] = [];
  t.mock.method(globalThis, "fetch", async () => jsonResponse({
    detail: "Travel session is required",
  }, 401));
  const adapter = createRegionMemoAdapter("region-a", "link-1", (state) => states.push(state));

  await assert.rejects(
    adapter.load(new AbortController().signal),
    (error: unknown) => error instanceof RegionMemoRequestError
      && error.status === 401
      && error.message.includes("다시 로그인"),
  );
  assert.deepEqual(states, ["session-expired"]);
});

test("conflicts preserve a conflict status for LinkedMemoView", async (t) => {
  t.mock.method(globalThis, "fetch", async () => jsonResponse({
    detail: { code: "memo_content_conflict" },
  }, 409));
  const adapter = createRegionMemoAdapter("region-a", "link-1");

  await assert.rejects(
    adapter.save({ content: "draft", baseRevision: "old" }, new AbortController().signal),
    (error: unknown) => error instanceof RegionMemoRequestError
      && error.status === 409
      && error.code === "memo_content_conflict",
  );
});

test("a binding conflict on save requests a binding refresh", async (t) => {
  const states: string[] = [];
  t.mock.method(globalThis, "fetch", async () => jsonResponse({
    detail: { code: "todo_memo_binding_conflict" },
  }, 409));
  const adapter = createRegionMemoAdapter("region-a", "stale-link", (state) => states.push(state));

  await assert.rejects(
    adapter.save({ content: "draft", baseRevision: "old" }, new AbortController().signal),
    (error: unknown) => error instanceof RegionMemoRequestError
      && error.status === 409
      && error.code === "todo_memo_binding_conflict",
  );
  assert.deepEqual(states, ["stale"]);
});

test("attachment URLs stay on the host origin and encode identifiers", () => {
  assert.equal(
    getRegionMemoImageUrl("region/a", "image id", "link/current"),
    "/api/regions/region%2Fa/todo-memo/images/image%20id?linkId=link%2Fcurrent",
  );
});
