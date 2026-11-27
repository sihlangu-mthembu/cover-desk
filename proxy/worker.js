// Cover Desk model proxy: a Cloudflare Worker that pays for visitors' chats.
//
// The four sites name this Worker as their publisher-funded router (agent-manifest.json,
// llm_router.publisher_funded). The browser runtime calls it with no key; the Worker adds
// the site's OpenRouter key from a secret and streams the reply back unchanged. A visitor
// who adds their own key in the chat settings goes to the BYOK router instead, and their
// key never comes here.
//
// Limits, because the URL is public:
// - the OpenRouter key itself has a hard credit limit (set when the key is made);
// - only the models named in the sites' network files, mapped to OpenRouter's names;
// - max_tokens and request size set here, since the runtime sends neither;
// - a per-visitor rate limit (Cloudflare's rate limiting binding, keyed by IP address);
// - browsers only from the four sites (CORS).
// Every refusal is plain text with CORS headers, so the chat shows it as written.

const UPSTREAM = "https://openrouter.ai/api/v1/chat/completions";

const DEFAULTS = {
  // Network-file model name → OpenRouter model id.
  MODEL_MAP: '{"alibaba/qwen3.8-flash":"qwen/qwen3.8-flash"}',
  MAX_TOKENS: "1200",
  MAX_BODY_BYTES: "120000",
  ALLOWED_ORIGINS: "https://cover-desk.pages.dev,https://halvane-mutual.pages.dev,https://merrow-vale.pages.dev,https://pebbl-insure.pages.dev",
};

const OUT_OF_FREE = "The free chat on this demo is busy or used up for now. To keep going, add your own key in ⚙ AI model settings (Otari or OpenRouter), or try again in a minute.";

export default {
  async fetch(request, env, ctx) {
    const config = { ...DEFAULTS, ...env };
    const origins = config.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
    const origin = request.headers.get("Origin") || "";
    const cors = origins.includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
      : { Vary: "Origin" };
    const text = (status, message) => new Response(message, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");

    if (request.method === "OPTIONS") return new Response(null, { status: origins.includes(origin) ? 204 : 403, headers: cors });
    if (origin && !origins.includes(origin)) return text(403, "This model proxy only serves the Cover Desk demo sites.");

    let models;
    try {
      models = JSON.parse(config.MODEL_MAP);
    } catch {
      return text(500, "The proxy's model list is not valid JSON.");
    }

    if (request.method === "GET" && path === "/v1/models") {
      return new Response(JSON.stringify({ object: "list", data: Object.keys(models).map((id) => ({ id, object: "model", owned_by: "cover-desk" })) }), { headers: { ...cors, "Content-Type": "application/json" } });
    }
    if (request.method === "GET" && (path === "" || path === "/v1")) {
      return text(200, "Cover Desk model proxy. POST /v1/chat/completions from the Cover Desk demo sites.");
    }
    if (request.method !== "POST" || path !== "/v1/chat/completions") return text(404, "Not found.");

    if (!config.OPENROUTER_API_KEY) return text(503, "The free chat on this demo is not switched on yet. Add your own key in ⚙ AI model settings to chat now.");

    // One visitor, one budget. The binding is optional so the Worker still runs without it.
    const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.PER_VISITOR) {
      const { success } = await env.PER_VISITOR.limit({ key: visitor });
      if (!success) return text(429, OUT_OF_FREE);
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
    const upstreamModel = models[body.model];
    if (!upstreamModel) return text(400, `The free chat on this site runs ${Object.keys(models).join(" or ")} only. To use ${String(body.model || "another model").slice(0, 60)}, add your own key in ⚙ AI model settings.`);

    // Pass the chat through, with this proxy's limits. The browser's Authorization header,
    // if any, is never read or forwarded.
    const forward = {
      model: upstreamModel,
      messages: body.messages,
      stream: true,
      max_tokens: Math.min(Number(body.max_tokens) || Infinity, Number(config.MAX_TOKENS)),
      reasoning: { effort: "low", exclude: true },
    };
    for (const key of ["tools", "tool_choice", "temperature", "top_p", "parallel_tool_calls", "stream_options"]) {
      if (body[key] !== undefined) forward[key] = body[key];
    }

    let upstream;
    try {
      upstream = await fetch(config.UPSTREAM || UPSTREAM, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.OPENROUTER_API_KEY}`,
          "HTTP-Referer": origin || origins[0] || "https://cover-desk.pages.dev",
          "X-Title": "Cover Desk (Open Agentic Web Challenge demo)",
        },
        body: JSON.stringify(forward),
      });
    } catch {
      return text(502, "The model provider could not be reached. Try again in a moment.");
    }
    if (upstream.status === 402) return text(429, OUT_OF_FREE);
    if (upstream.status === 429) return text(429, OUT_OF_FREE);
    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 200);
      console.log(JSON.stringify({ event: "upstream_error", status: upstream.status, detail }));
      return text(502, `The model provider answered ${upstream.status}. Try again in a moment, or add your own key in ⚙ AI model settings.`);
    }
    console.log(JSON.stringify({ event: "chat", origin, model: upstreamModel, messages: body.messages.length, tools: Array.isArray(body.tools) ? body.tools.length : 0, browser_authorization: request.headers.has("Authorization") }));
    return new Response(upstream.body, {
      status: 200,
      headers: { ...cors, "Content-Type": upstream.headers.get("Content-Type") || "text/event-stream", "Cache-Control": "no-store"},
    });
  },
};
