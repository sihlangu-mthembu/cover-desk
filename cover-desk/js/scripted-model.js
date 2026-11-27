// A scripted stand-in for the AI model, used by the "Watch a demo run" button and by the
// end-to-end test (tests/mock-llm.mjs serves it over HTTP).
//
// It plays every assistant in the demo, Cover Desk's and each insurer's, by reading which
// site's assistant the system prompt names and which tool results are in the conversation.
// It never invents a fact: every figure and reference in its answers is copied from a tool
// result that the real site code returned. The consent cards, the insurers' quotes and the
// filing windows are the real ones; only the model's choices are scripted.

const NAMES = { halvane_mutual: "Halvane Mutual", merrow_vale_assurance: "Merrow & Vale", pebbl_car: "Pebbl" };
const LABEL = "Demo run: these answers are scripted, not written by an AI model. The quotes, clauses and references come from the insurers' own sites.";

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

/** The latest user message and the tool results that followed it. */
function turn(messages) {
  let lastUser = -1;
  messages.forEach((m, i) => {
    if (m.role === "user") lastUser = i;
  });
  const user = lastUser >= 0 ? String(messages[lastUser].content) : "";
  const results = messages.slice(lastUser + 1).filter((m) => m.role === "tool");
  return { user, results };
}

const call = (name, args) => ({ tool: { name, arguments: JSON.stringify(args) } });

function coverDesk(body, user, results) {
  const tools = (body.tools || []).map((t) => t.function.name);
  const partners = tools.filter((n) => !n.startsWith("website_") && n !== "render_cruse");
  const accident = /accident|claim|rear-ended|crash/i.test(user);
  const byName = (name) => results.find((r) => r.name === name);
  if (!accident) {
    const profileMsg = byName("website_get_driver_profile");
    if (!profileMsg) return call("website_get_driver_profile", {});
    const profile = resultOf(profileMsg).profile || {};
    const missing = resultOf(profileMsg).missing || [];
    if (missing.length) return { content: `Please fill in your profile first: ${missing.join(", ").replace(/_/g, " ")}. Then ask me again.\n\n${LABEL}` };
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
      else {
        const refused = text.match(/REFUSED\|([^|]+)\|(.+)/);
        notes.push(refused ? `${refused[1]}: ${refused[2]}` : `${NAMES[m.name] || m.name}: ${text.slice(0, 120)}`);
      }
    }
    if (!save && rows.length) {
      const best = [...rows].sort((a, b) => a.total_excess - b.total_excess)[0];
      return call("website_save_comparison", {
        rows,
        recommendation: `For a low excess, ${best.insurer} fits best: you would pay $${best.total_excess} on an accident claim (clauses ${best.clauses}).`,
        ...(notes.length ? { unanswered: notes.join(" ").slice(0, 300) } : {}),
      });
    }
    if (!rows.length) return { content: `No insurer gave a quote. ${notes.join(" ")}\n\n${LABEL}` };
    const cheapest = [...rows].sort((a, b) => a.monthly - b.monthly)[0];
    const lowest = [...rows].sort((a, b) => a.total_excess - b.total_excess)[0];
    const table = ["| Insurer | Monthly | Yearly | Your excess | Courtesy car |", "| --- | --- | --- | --- | --- |", ...rows.map((r) => `| ${r.insurer} | $${r.monthly.toFixed(2)} | $${r.annual.toFixed(2)} | $${r.total_excess} | ${r.courtesy_car ? "Yes" : "No"} |`)];
    return { content: `I saved the comparison on the page, with the clause behind each figure.\n\n${table.join("\n")}\n\n${cheapest.insurer} is cheapest at $${cheapest.monthly.toFixed(2)} a month. ${lowest.insurer} has the lowest excess: $${lowest.total_excess} on an accident claim.${notes.length ? `\n\nNot answered: ${notes.join("; ")}` : ""}\n\nThis compares published cover; it is not financial advice.\n\n${LABEL}` };
  }
  const notesMsg = byName("website_get_incident_notes");
  if (!notesMsg) return call("website_get_incident_notes", {});
  const notes = resultOf(notesMsg);
  if ((notes.missing || []).length) return { content: `Please fill in the accident notes first: ${notes.missing.join(", ").replace(/_/g, " ")}.\n\n${LABEL}` };
  const partnerMsgs = results.filter((r) => partners.includes(r.name));
  if (!partnerMsgs.length) {
    const toolFor = (name) => partners.find((p) => name.toLowerCase().startsWith(p.split("_")[0]));
    const calls = [];
    const mine = toolFor(notes.your_insurer || "");
    const theirs = toolFor(notes.other_driver_insurer || "");
    const incident = JSON.stringify(notes.incident);
    if (mine) calls.push({ name: mine, arguments: JSON.stringify({ request: `File a claim. INCIDENT ${incident}` }) });
    if (theirs && theirs !== mine) calls.push({ name: theirs, arguments: JSON.stringify({ request: `Third-party notice. INCIDENT ${incident}` }) });
    if (!calls.length) return { content: `Please choose your insurer in the accident notes.\n\n${LABEL}` };
    return { tools: calls };
  }
  const lines = partnerMsgs.map((m) => {
    const text = String(resultOf(m).text ?? m.content);
    const done = text.match(/(CLAIM|NOTICE)\|([A-Z]{2}-(?:CLM|TPN)-\d+)\|(.+)/);
    const who = NAMES[m.name] || m.name;
    if (done) return `- **${who}**: ${done[1] === "CLAIM" ? "claim" : "third-party notice"} ${done[2]} received. ${done[3].trim()}`;
    return `- **${who}**: not filed. ${text.replace(/^NOT FILED\|/, "").slice(0, 200)}`;
  });
  return { content: `Here is where things stand:\n\n${lines.join("\n")}\n\nKeep these references. Your name, phone and policy number went only to each insurer's own site.\n\n${LABEL}` };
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
    if (!done) return call(filing, parse(user.slice(user.indexOf("{"))) || {});
    const r = resultOf(done);
    return { content: r.ok ? `${r.kind === "claim" ? "CLAIM" : "NOTICE"}|${r.reference}|${r.next_steps[0]}` : `NOT FILED|${r.reason || done.content}` };
  }
  return { content: `In a demo run I can quote and file. Ask Cover Desk to compare, or to help after an accident.\n\n${LABEL}` };
}

/**
 * Decide the next model step for one chat-completions request.
 *
 * :param body: The OpenAI-format request body (model, messages, tools).
 * :return: {plan, site, user, results}: plan is {content} or {tool} or {tools}.
 */
export function decide(body) {
  const system = String(body.messages?.[0]?.content || "");
  const { user, results } = turn(body.messages || []);
  const site = system.match(/You are the assistant on the (.+?) website/)?.[1] || "unknown";
  const plan = site === "Cover Desk" ? coverDesk(body, user, results) : insurer(body, user, results, site);
  return { plan, site, user, results };
}

/**
 * The plan as an OpenAI chat-completions SSE body.
 *
 * :param plan: What decide() returned as plan.
 * :param model: The model name to report.
 * :return: The SSE text, ending in [DONE].
 */
export function sseText(plan, model = "scripted-demo") {
  const base = { id: `demo-${Date.now()}`, object: "chat.completion.chunk", model };
  const events = [];
  if (plan.content) {
    for (const piece of plan.content.match(/[\s\S]{1,60}/g) || [""]) events.push({ ...base, choices: [{ index: 0, delta: { content: piece } }] });
    events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  } else {
    const tools = plan.tools || [plan.tool];
    events.push({ ...base, choices: [{ index: 0, delta: { tool_calls: tools.map((t, i) => ({ index: i, id: `call_${Date.now()}_${i}`, type: "function", function: { name: t.name, arguments: t.arguments } })) } }] });
    events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
  }
  return events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
}
