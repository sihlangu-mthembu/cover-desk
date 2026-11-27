#!/usr/bin/env node
// Open Cover check: the command-line half of the tester.
//
//   node open-cover/check.mjs site <network-url>     public files, CORS, profile tag, actions
//   node open-cover/check.mjs data <insurer-data.js> run the starter kit on your data and check every answer
//   node open-cover/check.mjs json <schema> <file>   check one JSON document against a profile shape
//
// Live answers through a site's action bridge need a browser: use open-cover/tester.html.
// Exit code 0 when every check passes, 1 when any fails.
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROFILE, ACTIONS, SCHEMAS, check } from "./open-cover.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const FIXTURES = [
  { driver_age: 23, years_licensed: 4, area: "old_town", car_value: 14000, parking: "street", km_per_month: 600, extra_drivers: "none", car_use: "commuting" },
  { driver_age: 45, years_licensed: 25, area: "hillcrest", car_value: 22000, parking: "garage", km_per_month: 300, extra_drivers: "named", car_use: "private" },
  { driver_age: 19, years_licensed: 1, area: "saltmarsh", car_value: 6000, parking: "street", km_per_month: 900, extra_drivers: "unnamed_sometimes", car_use: "business" },
  { driver_age: 71, years_licensed: 50, area: "harbourside", car_value: 9000, parking: "driveway", km_per_month: 150, extra_drivers: "none", car_use: "private" },
];
const INCIDENT = { incident_date: "2026-11-20", incident_time: "08:15", area: "harbourside", description: "Stopped at the lights; the car behind hit the back of mine.", vehicles_involved: 2, injuries: false, police_reference_obtained: true, drivable: true, fault_view: "other_driver" };

let failed = 0;
let passed = 0;
function report(ok, label, detail = "") {
  ok ? passed++ : failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
function shape(name, value, label) {
  const problems = check(SCHEMAS[name], value);
  report(problems.length === 0, label, problems.length ? problems.slice(0, 3).join("; ") : name);
  return problems.length === 0;
}

async function checkSite(networkUrl) {
  const url = new URL(networkUrl);
  const name = url.pathname.split("/").filter(Boolean).pop();
  const base = new URL("./", url).href;
  const get = async (path, label) => {
    const target = new URL(path, base).href;
    try {
      const response = await fetch(target, { headers: { Origin: "https://open-cover-check.example" } });
      const cors = response.headers.get("access-control-allow-origin");
      report(response.ok, `${label} loads`, `${response.status} ${target}`);
      report(cors === "*", `${label} allows other sites (CORS)`, cors ? `Access-Control-Allow-Origin: ${cors}` : "no Access-Control-Allow-Origin header");
      return response.ok ? await response.json() : null;
    } catch (error) {
      report(false, `${label} loads`, `${target}: ${error.message}`);
      return null;
    }
  };
  const manifest = await get("agent-manifest.json", "The manifest");
  if (!manifest) return;
  const net = manifest.networks?.find((n) => n.name === name);
  report(Boolean(net), `The manifest lists "${name}"`);
  if (!net) return;
  report((net.tags || []).includes(PROFILE), `It declares ${PROFILE} in its tags`, (net.tags || []).join(", "));
  const network = await get(net.hocon, "The network definition");
  if (network) report(Boolean(network.tools?.some((t) => t.name === net.front_man)), "The network has the front agent", net.front_man);
  const tools = manifest.actions?.agentTools || [];
  for (const key of ["facts", "wording", "quote"]) report(tools.includes(ACTIONS[key]), `It offers ${ACTIONS[key]}`);
  for (const key of ["claim", "notice"]) console.log(`${tools.includes(ACTIONS[key]) ? "pass" : "note"}  It offers ${ACTIONS[key]}${tools.includes(ACTIONS[key]) ? "" : " (optional)"}`);
  report(Boolean(manifest.actions?.bridge), "It has an action bridge", manifest.actions?.bridge || "actions.bridge missing");
  console.log(`\nLive answers need a browser: open the tester and paste ${networkUrl}`);
}

async function checkData(file) {
  // Run the starter kit's business rules on this data, the way a site built from the kit would.
  const dir = await mkdtemp(join(tmpdir(), "open-cover-"));
  try {
    await cp(join(ROOT, "kit/js/insurer.js"), join(dir, "insurer.js"));
    await cp(resolve(file), join(dir, "insurer-data.js"));
    await cp(join(HERE, "open-cover.js"), join(dir, "open-cover.js"));
    const { Insurer } = await import(pathToFileURL(join(dir, "insurer.js")).href);
    const base = "https://insurer.example/";
    const today = new Date("2026-11-27T12:00:00Z");
    shape("facts-result", Insurer.facts(base), "Facts");
    for (const query of ["excess", "courtesy car", "who can drive"]) {
      const found = Insurer.searchWording(query, base);
      if (shape("wording-result", found, `Wording search "${query}"`)) report(found.clauses.length > 0, `  finds clauses for "${query}"`, found.clauses.map((c) => c.id).join(", "));
    }
    for (const request of FIXTURES) {
      const label = `Quote for age ${request.driver_age}, ${request.car_use}, ${request.extra_drivers}`;
      const offer = Insurer.quote(request, today);
      if (offer.ok === false) { shape("refusal", offer, `${label}: refused`); continue; }
      if (!shape("quote-offer", offer, label)) continue;
      const applying = offer.excesses.filter((e) => e.applies_to_this_driver).reduce((s, e) => s + e.amount, 0);
      report(offer.total_excess_this_driver <= applying, "  total excess is made of excesses that apply", `$${offer.total_excess_this_driver} of $${applying}`);
      report(Math.abs(offer.premium.monthly * 12 - offer.premium.annual) <= 1, "  monthly and yearly agree", `$${offer.premium.monthly} x 12 vs $${offer.premium.annual}`);
      report(Insurer.quote(request, today).quote_id === offer.quote_id, "  same facts, same quote", offer.quote_id);
    }
    const leaky = Insurer.quote({ ...FIXTURES[0], full_name: "Test Person" }, today);
    report(leaky.ok === false, "A quote request carrying a name is refused");
    const problem = Insurer.incidentProblem?.(INCIDENT, today);
    report(!problem, "A week-old accident can be reported", problem || "accepted");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function checkJson(name, file) {
  if (!SCHEMAS[name]) {
    console.error(`Unknown shape "${name}". Shapes: ${Object.keys(SCHEMAS).join(", ")}`);
    process.exit(2);
  }
  shape(name, JSON.parse(await readFile(file, "utf8")), `${file} is a valid ${name}`);
}

const [mode, a, b] = process.argv.slice(2);
if (mode === "site" && a) await checkSite(a);
else if (mode === "data" && a) await checkData(a);
else if (mode === "json" && a && b) await checkJson(a, b);
else {
  console.error("Usage:\n  node open-cover/check.mjs site <network-url>\n  node open-cover/check.mjs data <insurer-data.js>\n  node open-cover/check.mjs json <shape> <file.json>");
  process.exit(2);
}
console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
