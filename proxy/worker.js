// Cover Desk model proxy: a Cloudflare Worker that runs visitors' chats on Workers AI.
//
// The four sites name this Worker as their publisher-funded router (agent-manifest.json,
// llm_router.publisher_funded), so visitors chat with no key. The Worker runs the chat on
// Cloudflare's own Workers AI through its AI binding: no provider key exists anywhere, and
// the account is on the Workers Free plan, whose daily free allocation is a hard stop, so
// the demo can never cost money. When the day's allocation is used up, the chat says so and
// points to ⚙ AI model settings, where a visitor can add their own key. A visitor's key goes
// to the BYOK router, never here.
//
// Limits, because the URL is public:
// - only the models named in the sites' network files, mapped to one Workers AI model;
// - max_tokens and request size set here, since the runtime sends neither;
// - a per-visitor rate limit (Cloudflare's rate limiting binding, keyed by IP address);
// - browsers only from the four sites (CORS).
// Every refusal is plain text with CORS headers, so the chat shows it as written.
//
// Workers AI streams either OpenAI chunks ({choices:[{delta}]}) or its own native chunks
// ({response, tool_calls}), depending on the model. The Worker always answers in OpenAI
// chunks, which is what the browser runtime reads.

const DEFAULTS = {
  // Network-file model names this Worker accepts, comma-separated.
  ACCEPT_MODELS: "alibaba/qwen3.8-flash",
  // The Workers AI model that answers them (Cloudflare's suggestion for fast tool calling).
  WORKERS_AI_MODEL: "@cf/zai-org/glm-4.7-flash",
  // Workers AI models a request may also name directly, for comparing models. Same limits.
  TRY_MODELS: "",
  MAX_TOKENS: "2000",
  MAX_BODY_BYTES: "120000",
  ALLOWED_ORIGINS: "https://cover-desk.pages.dev,https://halvane-mutual.pages.dev,https://merrow-vale.pages.dev,https://pebbl-insure.pages.dev",
};

const USED_UP = "Today's free chat on this demo is used up (it resets at 02:00 South Africa time, 00:00 UTC). To keep going now, add your own key in ⚙ AI model settings, or press \"Watch a demo run\".";
const BUSY = "The free chat is busy. Wait a minute and try again, or add your own key in ⚙ AI model settings.";

export default {
  async fetch(request, env) {
    const config = { ...DEFAULTS, ...env };
    const origins = String(config.ALLOWED_ORIGINS).split(",").map((s) => s.trim()).filter(Boolean);
    const origin = request.headers.get("Origin") || "";
    const cors = origins.includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
      : { Vary: "Origin" };
    const text = (status, message) => new Response(message, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    const accepted = String(config.ACCEPT_MODELS).split(",").map((s) => s.trim()).filter(Boolean);
    const tryable = String(config.TRY_MODELS).split(",").map((s) => s.trim()).filter(Boolean);

    if (request.method === "OPTIONS") return new Response(null, { status: origins.includes(origin) ? 204 : 403, headers: cors });
    if (origin && !origins.includes(origin)) return text(403, "This model proxy only serves the Cover Desk demo sites.");

    if (request.method === "GET" && path === "/v1/models") {
      return new Response(JSON.stringify({ object: "list", data: accepted.map((id) => ({ id, object: "model", owned_by: "cover-desk" })) }), { headers: { ...cors, "Content-Type": "application/json" } });
    }
    if (request.method === "GET" && (path === "" || path === "/v1")) {
      return text(200, "Cover Desk model proxy (Workers AI). POST /v1/chat/completions from the Cover Desk demo sites.");
    }
    if (request.method !== "POST" || path !== "/v1/chat/completions") return text(404, "Not found.");
    if (!env.AI) return text(503, "The free chat on this demo is not switched on. Add your own key in ⚙ AI model settings to chat now.");

    // One visitor, one budget. The binding is optional so the Worker still runs without it.
    if (env.PER_VISITOR) {
      const { success } = await env.PER_VISITOR.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
      if (!success) return text(429, BUSY);
    }

    const raw = await request.text();
    if (raw.length > Number(config.MAX_BODY_BYTES)) return text(413, "This conversation is too long for the free chat. Start a new chat, or add your own key in ⚙ AI model settings.");
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return text(400, "The request was not valid JSON.");
    }
    if (!body || typeof body !== "object" || !Array.isArray(body.messages)) return text(400, "The request has no messages.");
    const workersModel = tryable.includes(body.model) ? body.model : config.WORKERS_AI_MODEL;
    if (!accepted.includes(body.model) && !tryable.includes(body.model)) return text(400, `The free chat on this site runs ${accepted.join(" or ")} only. To use ${String(body.model || "another model").slice(0, 60)}, add your own key in ⚙ AI model settings.`);

    // The browser's Authorization header, if any, is never read or forwarded.
    const input = {
      messages: body.messages,
      stream: true,
      max_tokens: Math.min(Number(body.max_tokens) || Infinity, Number(config.MAX_TOKENS)),
    };
    if (Array.isArray(body.tools) && body.tools.length) input.tools = body.tools;
    for (const key of ["tool_choice", "temperature", "top_p"]) if (body[key] !== undefined) input[key] = body[key];
    // Steady tool use matters more than variety here: one comparison is about 17 calls.
    if (input.temperature === undefined) input.temperature = Number(config.TEMPERATURE ?? 0.2);

    let result;
    try {
      result = await env.AI.run(workersModel, input);
    } catch (error) {
      const message = String(error?.message || error);
      console.log(JSON.stringify({ event: "ai_error", message: message.slice(0, 300) }));
      if (/allocation|neuron|quota|4006|daily/i.test(message)) return text(429, USED_UP);
      if (/capacity|overloaded|3040|timeout|rate/i.test(message)) return text(503, BUSY);
      return text(502, `The free chat could not answer just now (${message.slice(0, 120)}). Try again, or add your own key in ⚙ AI model settings.`);
    }
    console.log(JSON.stringify({ event: "chat", origin, model: workersModel, messages: body.messages.length, tools: input.tools?.length || 0, browser_authorization: request.headers.has("Authorization") }));
    return new Response(toOpenAiStream(result, workersModel), {
      status: 200,
      headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
};

/**
 * Turn whatever Workers AI returned into an OpenAI chat-completions SSE stream.
 *
 * :param result: A ReadableStream of SSE bytes, or a finished (non-streamed) result object.
 * :param model: The model that answered, reported so the chat's badge names it.
 * :return: A ReadableStream of OpenAI `chat.completion.chunk` events ending in [DONE].
 */
export function toOpenAiStream(result, model) {
  const encoder = new TextEncoder();
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  let toolCount = 0;
  let sawTools = false;
  let finished = false;

  // Native tool calls arrive whole or in pieces; give each an index and an id.
  const nativeTools = (calls) => calls.map((call) => {
    const fn = call.function || call;
    let index;
    if (Number.isInteger(call.index)) {
      index = call.index;
      toolCount = Math.max(toolCount, index + 1);
    } else index = toolCount++;
    const out = { index };
    if (call.id || fn.name) {
      out.id = call.id || `call_${index}_${created}`;
      out.type = "function";
    }
    const f = {};
    if (fn.name) f.name = fn.name;
    if (fn.arguments !== undefined) f.arguments = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments);
    out.function = f;
    return out;
  });

  const handle = (data, emit) => {
    if (data === "[DONE]") return;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (Array.isArray(event.choices)) {
      for (const c of event.choices) {
        if (c.delta?.tool_calls?.length) sawTools = true;
        if (c.finish_reason) finished = true;
      }
      if (event.choices.length) emit(`data: ${JSON.stringify(event)}\n\n`);
      return;
    }
    const content = typeof event.response === "string" ? event.response : "";
    const calls = Array.isArray(event.tool_calls) ? event.tool_calls.filter(Boolean) : [];
    if (content) emit(chunk({ role: "assistant", content }));
    if (calls.length) {
      sawTools = true;
      emit(chunk({ role: "assistant", tool_calls: nativeTools(calls) }));
    }
  };

  return new ReadableStream({
    async start(controller) {
      const emit = (s) => controller.enqueue(encoder.encode(s));
      try {
        if (result && typeof result.getReader === "function") {
          const reader = result.pipeThrough(new TextDecoderStream()).getReader();
          let buffer = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            let cut;
            while ((cut = buffer.indexOf("\n")) >= 0) {
              const line = buffer.slice(0, cut).trim();
              buffer = buffer.slice(cut + 1);
              if (line.startsWith("data:")) handle(line.slice(5).trim(), emit);
            }
          }
          if (buffer.trim().startsWith("data:")) handle(buffer.trim().slice(5).trim(), emit);
        } else if (result && typeof result === "object") {
          // A finished answer: OpenAI shape, or native {response, tool_calls}.
          const message = result.choices?.[0]?.message;
          if (message) {
            if (message.content) emit(chunk({ role: "assistant", content: message.content }));
            if (message.tool_calls?.length) {
              sawTools = true;
              emit(chunk({ role: "assistant", tool_calls: message.tool_calls.map((c, index) => ({ index, ...c })) }));
            }
          } else handle(JSON.stringify(result), emit);
        }
        if (!finished) emit(chunk({}, sawTools ? "tool_calls" : "stop"));
        emit("data: [DONE]\n\n");
      } catch (error) {
        console.log(JSON.stringify({ event: "stream_error", message: String(error?.message || error).slice(0, 300) }));
        emit(chunk({}, "stop"));
        emit("data: [DONE]\n\n");
      }
      controller.close();
    },
  });
}
