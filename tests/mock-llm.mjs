#!/usr/bin/env node
// A scripted stand-in for an OpenAI-compatible LLM router, for the end-to-end test.
//
// It plays every agent in the demo (Cover Desk's assistant and each insurer's) by
// reading which site's assistant the system prompt names and which tool results are in
// the conversation. It never invents facts: every figure in its answers is copied from a
// tool result the real site code returned. It lets a browser run the whole cross-site
// flow (consent cards, bridge reads in hidden frames, filing windows) with no AI key.
//
//   node tests/mock-llm.mjs 9099
import http from "node:http";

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

/** A tool message's result object, whatever wrapper the runtime puts around it. */
function resultOf(message) {
  const outer = parse(message.content);
  if (!outer) return { text: message.content };
  return outer.result ?? outer.receipt?.result ?? outer;
}

function turn(messages) {
  let lastUser = -1;
  messages.forEach((m, i) => {
    if (m.role === "user") lastUser = i;
  });
  const user = lastUser >= 0 ? String(messages[lastUser].content) : "";
  const results = messages.slice(lastUser + 1).filter((m) => m.role === "tool");
  return { user, results };
}

function call(name, args) {
  return { tool: { name, arguments: JSON.stringify(args) } };
}

function coverDesk(body, user, results) {
  const tools = (body.tools || []).map((t) => t.function.name);
  const partners = tools.filter((n) => !n.startsWith("website_") && n !== "render_cruse");
  const accident = /accident|claim|rear-ended|crash/i.test(user);
  const byName = (name) => results.find((r) => r.name === name);
  if (!accident) {
    const profileMsg = byName("website_get_driver_profile");
    if (!profileMsg) return call("website_get_driver_profile", {});
    const profile = resultOf(profileMsg).profile || {};
    const partnerMsgs = results.filter((r) => partners.includes(r.name));
    if (!partnerMsgs.length) {
      const p = profile;
      const request = `Car quote: age ${p.driver_age}, licensed ${p.years_licensed}, area ${p.area}, car ${p.car_value}, parking ${p.parking}, km ${p.km_per_month}, drivers ${p.extra_drivers}, use ${p.car_use}. Premium, my excess, courtesy car, exclusions, clauses.`;
      return { tools: partners.map((name) => ({ name, arguments: JSON.stringify({ request }) })) };
    }
    const save = byName("website_save_comparison");
    const rows = [];
    const notes = [];
    for (const m of partnerMsgs) {
      const text = String(resultOf(m).text ?? m.content);
      const q = text.match(/QUOTE\|([^|]+)\|([\d.]+)\|([\d.]+)\|(\d+)\|(yes|no)\|([^|]*)\|([^|\n"]*)/);
      if (q) rows.push({ insurer: q[1], monthly: Number(q[2]), annual: Number(q[3]), total_excess: Number(q[4]), courtesy_car: q[5] === "yes", key_points: q[6] || "No exclusion flagged for this profile.", clauses: q[7] || "3.1" });
      else notes.push(`${m.name}: ${text.slice(0, 120)}`);
    }
    if (!save && rows.length) {
      const best = [...rows].sort((a, b) => a.total_excess - b.total_excess)[0];
      return call("website_save_comparison", {
        rows,
        recommendation: `For a low excess, ${best.insurer} fits best: you would pay $${best.total_excess} on an accident claim (clauses ${best.clauses}).`,
        ...(notes.length ? { unanswered: notes.join(" ").slice(0, 300) } : {}),
      });
    }
    const table = ["| Insurer | Monthly | Yearly | Your excess | Courtesy car |", "| --- | --- | --- | --- | --- |", ...rows.map((r) => `| ${r.insurer} | $${r.monthly.toFixed(2)} | $${r.annual.toFixed(2)} | $${r.total_excess} | ${r.courtesy_car ? "Yes" : "No"} |`)];
    return { content: `${table.join("\n")}\n\n${notes.length ? `Not answered: ${notes.join("; ")}\n\n` : ""}This compares published cover; it is not financial advice. (Scripted test model.)` };
  }
  const notesMsg = byName("website_get_incident_notes");
  if (!notesMsg) return call("website_get_incident_notes", {});
  const notes = resultOf(notesMsg);
  const partnerMsgs = results.filter((r) => partners.includes(r.name));
  if (!partnerMsgs.length) {
    const toolFor = (name) => partners.find((p) => name.toLowerCase().startsWith(p.split("_")[0]));
    const calls = [];
    const mine = toolFor(notes.your_insurer || "");
    const theirs = toolFor(notes.other_driver_insurer || "");
    const incident = JSON.stringify(notes.incident);
    if (mine) calls.push({ name: mine, arguments: JSON.stringify({ request: `File a claim. INCIDENT ${incident}` }) });
    if (theirs && theirs !== mine) calls.push({ name: theirs, arguments: JSON.stringify({ request: `Third-party notice. INCIDENT ${incident}` }) });
    if (!calls.length) return { content: "Please choose your insurer in the accident notes. (Scripted test model.)" };
    return { tools: calls };
  }
  const lines = partnerMsgs.map((m) => `${m.name}: ${String(resultOf(m).text ?? m.content).slice(0, 200)}`);
  return { content: `${lines.join("\n")}\n\n(Scripted test model.)` };
}

function insurer(body, user, results, name) {
  const byName = (tool) => results.find((r) => r.name === tool);
  if (/^Car quote:/i.test(user)) {
    const quoteMsg = byName("website_get_car_quote");
    if (!quoteMsg) {
      const n = (key) => Number(user.match(new RegExp(`${key} (\\d+)`))?.[1]);
      const w = (key) => user.match(new RegExp(`${key} ([a-z_]+)`))?.[1];
      return call("website_get_car_quote", { driver_age: n("age"), years_licensed: n("licensed"), area: w("area"), car_value: n("car"), parking: w("parking"), km_per_month: n("km"), extra_drivers: w("drivers"), car_use: w("use") });
    }
    const q = resultOf(quoteMsg);
    if (!q.ok) return { content: `REFUSED|${name}|${q.reason}` };
    const courtesy = q.benefits.find((b) => /courtesy/i.test(b.name))?.included ? "yes" : "no";
    const flagged = q.exclusions.filter((x) => x.relevant_to_this_driver).map((x) => `${x.summary} (${x.clause})`).join(" ").slice(0, 190);
    const clauses = [...new Set(q.excesses.filter((e) => e.applies_to_this_driver && !/glass|theft/i.test(e.situation)).map((e) => e.clause))].join(", ");
    return { content: `QUOTE|${q.insurer}|${q.premium.monthly}|${q.premium.annual}|${q.total_excess_this_driver}|${courtesy}|${flagged}|${clauses}` };
  }
  const filing = /^File a claim/i.test(user) ? "website_start_car_claim" : /^Third-party notice/i.test(user) ? "website_notify_third_party_incident" : null;
  if (filing) {
    const done = byName(filing);
    if (!done) {
      const incident = parse(user.slice(user.indexOf("{"))) || {};
      return call(filing, incident);
    }
    const r = resultOf(done);
    return { content: r.ok ? `${r.kind === "claim" ? "CLAIM" : "NOTICE"}|${r.reference}|${r.next_steps[0]}` : `NOT FILED|${r.reason || done.content}` };
  }
  return { content: `I can answer questions about ${name}'s car cover. (Scripted test model.)` };
}

function decide(body) {
  const system = String(body.messages?.[0]?.content || "");
  const { user, results } = turn(body.messages || []);
  const site = system.match(/You are the assistant on the (.+?) website/)?.[1] || "unknown";
  const plan = site === "Cover Desk" ? coverDesk(body, user, results) : insurer(body, user, results, site);
  LOG.push({ site, user: user.slice(0, 80), results: results.map((r) => r.name), plan: plan.content ? "answer" : (plan.tools || [plan.tool]).map((t) => t.name) });
  return plan;
}

function sse(res, plan) {
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const base = { id: "mock", object: "chat.completion.chunk", model: "scripted-test-model" };
  if (plan.content) {
    for (const piece of plan.content.match(/[\s\S]{1,60}/g) || [""]) {
      send({ ...base, choices: [{ index: 0, delta: { content: piece } }] });
    }
    send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  } else {
    const tools = plan.tools || [plan.tool];
    send({ ...base, choices: [{ index: 0, delta: { tool_calls: tools.map((t, i) => ({ index: i, id: `call_${Date.now()}_${i}`, type: "function", function: { name: t.name, arguments: t.arguments } })) } }] });
    send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
  }
  res.write("data: [DONE]\n\n");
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
      sse(res, decide(body));
    });
    return;
  }
  res.statusCode = 404;
  res.end("not found");
}).listen(PORT, "127.0.0.1", () => console.log(`Scripted test model on http://127.0.0.1:${PORT}/v1`));
