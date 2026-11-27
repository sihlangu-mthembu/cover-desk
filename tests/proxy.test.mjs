// Unit tests for the model proxy, with a stand-in for the Workers AI binding.
// Run: node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../proxy/worker.js";

const SITE = "https://cover-desk.pages.dev";
const MODEL = "alibaba/qwen3.8-flash";
const sse = (events) => new ReadableStream({ start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(`data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`)); c.close(); } });
let ran = null;
const ai = (reply) => ({ run: async (model, input) => { ran = { model, input }; if (reply instanceof Error) throw reply; return typeof reply === "function" ? reply() : reply; } });
const env = (reply, extra = {}) => ({ AI: ai(reply), ...extra });
const call = (body, { origin = SITE, headers = {}, method = "POST", path = "/v1/chat/completions", e = env(sse([{ response: "ok" }])) } = {}) =>
  worker.fetch(new Request(`https://proxy.example${path}`, { method, headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), ...headers }, body: method === "POST" ? JSON.stringify(body) : undefined }), e);
const chat = { model: MODEL, messages: [{ role: "user", content: "hi" }], stream: true, tools: [{ type: "function", function: { name: "website_get_driver_profile", parameters: { type: "object", properties: {} } } }] };

/** Read an SSE reply the way the browser runtime does. */
async function readLikeRuntime(response) {
  const text = await response.text();
  let content = "";
  const calls = [];
  let finish = null;
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
    const choice = JSON.parse(line.slice(5)).choices?.[0];
    if (!choice) continue;
    if (choice.delta?.content) content += choice.delta.content;
    for (const tc of choice.delta?.tool_calls || []) {
      calls[tc.index] ||= { id: tc.id, name: "", arguments: "" };
      if (tc.id) calls[tc.index].id = tc.id;
      calls[tc.index].name += tc.function?.name || "";
      calls[tc.index].arguments += tc.function?.arguments || "";
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  return { content, calls, finish, done: text.trim().endsWith("data: [DONE]") };
}

test.beforeEach(() => { ran = null; });

test("runs the chat on Workers AI with the proxy's limits", async () => {
  const r = await call(chat, { headers: { Authorization: "Bearer visitor-key" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal(ran.model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(ran.input.max_tokens, 2000);
  assert.equal(ran.input.stream, true);
  assert.equal(ran.input.tools.length, 1);
  assert.ok(!JSON.stringify(ran).includes("visitor-key"), "the browser's key is never passed on");
  const out = await readLikeRuntime(r);
  assert.deepEqual([out.content, out.finish, out.done], ["ok", "stop", true]);
});

test("turns native tool calls into OpenAI tool-call chunks", async () => {
  const e = env(() => sse([{ response: "" }, { tool_calls: [{ name: "website_get_driver_profile", arguments: {} }, { name: "halvane_mutual", arguments: { inquiry: "Car quote" } }] }, "[DONE]"]));
  const out = await readLikeRuntime(await call(chat, { e }));
  assert.equal(out.finish, "tool_calls");
  assert.deepEqual(out.calls.map((c) => c.name), ["website_get_driver_profile", "halvane_mutual"]);
  assert.deepEqual(JSON.parse(out.calls[1].arguments), { inquiry: "Car quote" });
  assert.ok(out.calls.every((c) => c.id), "every call has an id");
});

test("passes OpenAI-format chunks through unchanged", async () => {
  const events = [
    { id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "website_save_comparison", arguments: "{\"rows\":" } }] } }] },
    { id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "[]}" } }] } }] },
    { id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
    "[DONE]",
  ];
  const out = await readLikeRuntime(await call(chat, { e: env(() => sse(events)) }));
  assert.deepEqual(out.calls, [{ id: "call_a", name: "website_save_comparison", arguments: "{\"rows\":[]}" }]);
  assert.equal(out.finish, "tool_calls");
});

test("handles a finished, non-streamed answer", async () => {
  const out = await readLikeRuntime(await call(chat, { e: env({ choices: [{ message: { content: "done" } }] }) }));
  assert.equal(out.content, "done");
});

test("says the free allowance is used up, in plain text, and never charges", async () => {
  const r = await call(chat, { e: env(new Error("4006: you have used up your daily free allocation of 10,000 neurons")) });
  assert.equal(r.status, 429);
  assert.match(r.headers.get("Content-Type"), /text\/plain/);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.match(await r.text(), /own key/);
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
  assert.equal((await call(chat, { origin: "https://evil.example" })).status, 403);
  assert.equal(ran, null);
});

test("refuses a model the site does not offer", async () => {
  const r = await call({ ...chat, model: "openai/gpt-6" });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /own key/);
  assert.equal(ran, null);
});

test("refuses an oversized conversation", async () => {
  assert.equal((await call({ ...chat, messages: [{ role: "user", content: "x".repeat(130000) }] })).status, 413);
});

test("rate limits per visitor", async () => {
  const e = env(sse([]), { PER_VISITOR: { limit: async ({ key }) => ({ success: key !== "203.0.113.9" }) } });
  const r = await call(chat, { e, headers: { "CF-Connecting-IP": "203.0.113.9" } });
  assert.equal(r.status, 429);
  assert.equal(ran, null);
});

test("lists the offered model", async () => {
  const r = await call(null, { method: "GET", path: "/v1/models" });
  assert.deepEqual((await r.json()).data.map((m) => m.id), [MODEL]);
});
