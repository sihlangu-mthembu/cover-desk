#!/usr/bin/env node
// The scripted model (cover-desk/js/scripted-model.js) served as an OpenAI-compatible
// router, for the end-to-end test. It lets a browser run the whole cross-site flow
// (consent cards, bridge reads in hidden frames, filing windows) with no AI key, and logs
// every message it receives so the test can check what reached "the model".
//
//   node tests/mock-llm.mjs 9099
import http from "node:http";
import { decide, sseText } from "../cover-desk/js/scripted-model.js";

const PORT = Number(process.argv[2] || 9099);
const LOG = [];
const SEEN = [];

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function plan(body) {
  const { plan, site, user, results } = decide(body);
  LOG.push({ site, user: user.slice(0, 80), results: results.map((r) => r.name), plan: plan.content ? "answer" : (plan.tools || [plan.tool]).map((t) => t.name) });
  return plan;
}

function sse(res, step) {
  res.write(sseText(step, "scripted-test-model"));
  res.end();
}

http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.end();
  if (req.method === "GET" && req.url.endsWith("/log")) {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ log: LOG, seen: SEEN, authorization_seen: LOG.authSeen || false }));
  }
  if (req.method === "POST" && req.url.endsWith("/chat/completions")) {
    if (req.headers.authorization) LOG.authSeen = true;
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      const body = parse(data) || {};
      SEEN.push((body.messages || []).map((m) => `${m.role}: ${m.content ?? ""} ${JSON.stringify(m.tool_calls || "")}`).join("\n"));
      res.setHeader("Content-Type", "text/event-stream");
      sse(res, plan(body));
    });
    return;
  }
  res.statusCode = 404;
  res.end("not found");
}).listen(PORT, "127.0.0.1", () => console.log(`Scripted test model on http://127.0.0.1:${PORT}/v1`));
