// Unit tests for the model proxy, with a stand-in for OpenRouter.
// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../proxy/worker.js";

const SITE = "https://cover-desk.pages.dev";
const env = (extra = {}) => ({ OPENROUTER_API_KEY: "sk-test-not-real", ...extra });
const call = (body, { origin = SITE, headers = {}, method = "POST", path = "/v1/chat/completions", e = env() } = {}) =>
  worker.fetch(new Request(`https://proxy.example${path}`, { method, headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), ...headers }, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }), e);
const chat = { model: "alibaba/qwen3.8-flash", messages: [{ role: "user", content: "hi" }], stream: true, tools: [{ type: "function", function: { name: "x", parameters: {} } }] };

let sent = null;
test.beforeEach(() => {
  sent = null;
  globalThis.fetch = async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  };
});

test("forwards a chat with the site's key, mapped model and limits", async () => {
  const r = await call(chat, { headers: { Authorization: "Bearer visitor-key" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.match(await r.text(), /ok/);
  assert.equal(sent.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(sent.init.headers.Authorization, "Bearer sk-test-not-real");
  assert.equal(sent.body.model, "qwen/qwen3.8-flash");
  assert.equal(sent.body.max_tokens, 1200);
  assert.equal(sent.body.stream, true);
  assert.equal(sent.body.tools.length, 1);
  assert.ok(!JSON.stringify(sent).includes("visitor-key"), "the browser's key is never forwarded");
});

test("answers the CORS preflight for the four sites only", async () => {
  const ok = await call(null, { method: "OPTIONS" });
  assert.equal(ok.status, 204);
  assert.match(ok.headers.get("Access-Control-Allow-Methods"), /POST/);
  const other = await call(null, { method: "OPTIONS", origin: "https://evil.example" });
  assert.equal(other.status, 403);
  assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);
});

test("refuses other web pages", async () => {
  const r = await call(chat, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
  assert.equal(sent, null);
});

test("refuses a model the site does not pay for, in plain text", async () => {
  const r = await call({ ...chat, model: "openai/gpt-6" });
  assert.equal(r.status, 400);
  assert.match(r.headers.get("Content-Type"), /text\/plain/);
  assert.match(await r.text(), /own key/);
  assert.equal(sent, null);
});

test("refuses an oversized conversation", async () => {
  const r = await call({ ...chat, messages: [{ role: "user", content: "x".repeat(130000) }] });
  assert.equal(r.status, 413);
});

test("rate limits per visitor", async () => {
  const r = await call(chat, { e: env({ PER_VISITOR: { limit: async ({ key }) => ({ success: key !== "203.0.113.9" }) } }), headers: { "CF-Connecting-IP": "203.0.113.9" } });
  assert.equal(r.status, 429);
  assert.match(await r.text(), /own key/);
  assert.equal(sent, null);
});

test("says so when no key is set yet", async () => {
  const r = await call(chat, { e: {} });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
});

test("turns a spent provider key into a friendly 429", async () => {
  globalThis.fetch = async () => new Response("Insufficient credits", { status: 402 });
  const r = await call(chat);
  assert.equal(r.status, 429);
  assert.match(await r.text(), /used up/);
});

test("lists the paid model", async () => {
  const r = await call(null, { method: "GET", path: "/v1/models" });
  assert.deepEqual((await r.json()).data.map((m) => m.id), ["alibaba/qwen3.8-flash"]);
});
