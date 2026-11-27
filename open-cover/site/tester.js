// Open Cover tester: checks a live insurer's agentic website against the Open Cover
// profile, from the browser, the way any agentic site would call it.
//
// It reads the site's public files, connects to its action bridge in a hidden frame,
// runs its shared reads with fixed test profiles and checks every answer against the
// profile's schemas. It never runs a filing: those open a window and would file for real.
import { ActionBridgeClient } from "../runtime/action-transport.js";
import { PROFILE, ACTIONS, SCHEMAS, QUOTE_REQUEST, WORDING_REQUEST, INCIDENT_REPORT, FACTS_REQUEST, check } from "./open-cover.js";

const FIXTURES = [
  { label: "a 23-year-old commuter, street parking", request: { driver_age: 23, years_licensed: 4, area: "old_town", car_value: 14000, parking: "street", km_per_month: 600, extra_drivers: "none", car_use: "commuting" } },
  { label: "a 45-year-old, garage, low mileage", request: { driver_age: 45, years_licensed: 25, area: "hillcrest", car_value: 22000, parking: "garage", km_per_month: 300, extra_drivers: "named", car_use: "private" } },
  { label: "a 19-year-old new driver lending the car", request: { driver_age: 19, years_licensed: 1, area: "saltmarsh", car_value: 6000, parking: "street", km_per_month: 900, extra_drivers: "unnamed_sometimes", car_use: "business" } },
];

class Tester {
  constructor(form, out) {
    this.form = form;
    this.out = out;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.run(form.elements.url.value.trim());
    });
    for (const button of document.querySelectorAll("[data-example]")) {
      button.addEventListener("click", () => {
        form.elements.url.value = button.dataset.example;
        this.run(button.dataset.example);
      });
    }
  }

  async run(networkUrl) {
    this.out.replaceChildren();
    this.counts = { pass: 0, warn: 0, fail: 0 };
    this.summary = this.el("p", "Running…", "summary");
    this.out.append(this.summary);
    let client = null;
    try {
      const url = new URL(networkUrl);
      const name = url.pathname.split("/").filter(Boolean).pop();
      const base = new URL("./", url).href;
      const section = this.section("Public files");
      const manifest = await this.fetchJson(section, new URL("agent-manifest.json", base).href, "The manifest");
      if (!manifest) return this.finish();
      const net = manifest.networks?.find((n) => n.name === name);
      this.verdict(section, Boolean(net), `The manifest lists a network named "${name}"`, net ? `front agent ${net.front_man}` : `names found: ${(manifest.networks || []).map((n) => n.name).join(", ") || "none"}`);
      if (!net) return this.finish();
      this.verdict(section, (net.tags || []).includes(PROFILE), `It declares the ${PROFILE} profile in its tags`, (net.tags || []).join(", ") || "no tags", "warn");
      const network = await this.fetchJson(section, new URL(net.hocon, base).href, "The network definition");
      if (network) {
        const front = network.tools?.find((t) => t.name === net.front_man);
        this.verdict(section, Boolean(front), "The network has the manifest's front agent", net.front_man);
      }
      const tools = manifest.actions?.agentTools || [];
      for (const key of ["facts", "wording", "quote"]) {
        this.verdict(section, tools.includes(ACTIONS[key]), `It offers the read ${ACTIONS[key]}`, tools.includes(ACTIONS[key]) ? "listed in actions.agentTools" : "missing from actions.agentTools");
      }
      for (const key of ["claim", "notice"]) {
        this.verdict(section, tools.includes(ACTIONS[key]), `It offers the filing ${ACTIONS[key]}`, tools.includes(ACTIONS[key]) ? "listed" : "not offered (optional)", "warn");
      }
      if (!manifest.actions?.bridge) {
        this.verdict(section, false, "It has an action bridge", "actions.bridge is missing, so other sites cannot read live quotes");
        return this.finish();
      }

      const bridgeSection = this.section("Action bridge");
      const bridgeUrl = new URL(manifest.actions.bridge, base).href;
      client = new ActionBridgeClient(bridgeUrl, manifest.brand);
      try {
        await client.connect(false);
        this.verdict(bridgeSection, true, "The bridge loads in a hidden frame", bridgeUrl);
      } catch (error) {
        this.verdict(bridgeSection, false, "The bridge loads in a hidden frame", error.message);
        return this.finish();
      }
      const catalog = await client.request("catalog");
      const byName = Object.fromEntries((catalog || []).map((a) => [a.name, a]));
      this.verdict(bridgeSection, Array.isArray(catalog), "It returns an action catalogue", `${catalog?.length ?? 0} actions shared with ${location.origin}`);
      const expect = [[ACTIONS.facts, FACTS_REQUEST, "read"], [ACTIONS.wording, WORDING_REQUEST, "read"], [ACTIONS.quote, QUOTE_REQUEST, "read"], [ACTIONS.claim, INCIDENT_REPORT, "irreversible"], [ACTIONS.notice, INCIDENT_REPORT, "irreversible"]];
      for (const [action, schema, effect] of expect) {
        const def = byName[action];
        const optional = effect !== "read";
        if (!def) {
          this.verdict(bridgeSection, false, `${action} is shared with this site`, optional ? "not shared with this origin (filings may be limited to named partners)" : "not in the catalogue: check its callerOrigins", optional ? "warn" : "fail");
          continue;
        }
        const diff = Tester.schemaDiff(schema, def.inputSchema);
        this.verdict(bridgeSection, !diff, `${action} takes the profile's input`, diff || "same fields, types and choices");
        this.verdict(bridgeSection, def.effect === effect, `${action} is marked ${effect}`, `marked ${def.effect}`);
      }

      const reads = this.section("Answers");
      const exec = (name, args) => client.request("execute", { name, args, requestId: `open-cover-test-${Date.now()}-${Math.random().toString(16).slice(2)}` }).then(Tester.unwrap);
      if (byName[ACTIONS.facts]) {
        const facts = await exec(ACTIONS.facts, {}).catch((e) => ({ error: e.message }));
        this.checkShape(reads, "facts-result", facts, "Its facts follow the profile");
      }
      if (byName[ACTIONS.wording]) {
        for (const query of ["excess", "courtesy car"]) {
          const found = await exec(ACTIONS.wording, { query }).catch((e) => ({ error: e.message }));
          this.checkShape(reads, "wording-result", found, `Its wording search for "${query}" follows the profile`);
          if (query === "excess" && found?.clauses) {
            this.verdict(reads, found.clauses.length > 0, "The wording search finds clauses about the excess", found.clauses.map((c) => c.id).join(", ") || "none found");
          }
        }
      }
      if (byName[ACTIONS.quote]) {
        let first = null;
        for (const fixture of FIXTURES) {
          const offer = await exec(ACTIONS.quote, fixture.request).catch((e) => ({ error: e.message }));
          if (offer?.ok === false) {
            this.checkShape(reads, "refusal", offer, `It refuses ${fixture.label} with a reason`);
            continue;
          }
          if (this.checkShape(reads, "quote-offer", offer, `Its quote for ${fixture.label} follows the profile`)) {
            const applying = offer.excesses.filter((e) => e.applies_to_this_driver).reduce((s, e) => s + e.amount, 0);
            this.verdict(reads, offer.total_excess_this_driver <= applying, "The driver's total excess is made of excesses that apply to them", `$${offer.total_excess_this_driver} of $${applying} that apply`);
            this.verdict(reads, Math.abs(offer.premium.monthly * 12 - offer.premium.annual) <= 1, "Monthly and yearly premiums agree", `$${offer.premium.monthly} × 12 against $${offer.premium.annual}`);
            first ||= { fixture, offer };
          }
        }
        if (first) {
          const again = await exec(ACTIONS.quote, first.fixture.request).catch((e) => ({ error: e.message }));
          this.verdict(reads, again?.quote_id === first.offer.quote_id && again?.premium?.annual === first.offer.premium.annual, "The same facts get the same quote", `${first.offer.quote_id} then ${again?.quote_id}`);
        }
        const privacy = this.section("Privacy");
        const leaked = await exec(ACTIONS.quote, { ...FIXTURES[0].request, full_name: "Test Person" }).then((r) => ({ result: r }), (e) => ({ error: e.message }));
        const refused = Boolean(leaked.error) || leaked.result?.ok === false;
        this.verdict(privacy, refused, "A quote request carrying a name is refused", refused ? (leaked.error || leaked.result.reason).slice(0, 160) : "it was answered: the input schema must reject extra fields");
      }
    } catch (error) {
      this.verdict(this.section("Error"), false, "The test could not finish", error.message);
    } finally {
      client?.dispose();
    }
    this.finish();
  }

  static unwrap(value) {
    if (value && typeof value === "object" && "result" in value && ("status" in value || "receipt" in value)) return value.result;
    return value;
  }

  static schemaDiff(want, got) {
    if (!got || got.type !== "object") return "no object input schema";
    const problems = [];
    const req = (s) => JSON.stringify([...(s.required || [])].sort());
    if (req(want) !== req(got)) problems.push(`required ${req(got)} instead of ${req(want)}`);
    for (const [key, w] of Object.entries(want.properties || {})) {
      const g = got.properties?.[key];
      if (!g) { problems.push(`no "${key}"`); continue; }
      if (g.type !== w.type) problems.push(`"${key}" is ${g.type}, not ${w.type}`);
      if (w.enum && JSON.stringify(g.enum) !== JSON.stringify(w.enum)) problems.push(`"${key}" choices differ`);
    }
    for (const key of Object.keys(got.properties || {})) {
      if (!want.properties?.[key]) problems.push(`extra field "${key}"`);
    }
    if (got.additionalProperties !== false) problems.push("does not reject extra fields");
    return problems.join("; ");
  }

  async fetchJson(section, url, what) {
    try {
      const response = await fetch(url, { credentials: "omit" });
      if (!response.ok) {
        this.verdict(section, false, `${what} loads`, `${url} answered ${response.status}`);
        return null;
      }
      const data = await response.json();
      this.verdict(section, true, `${what} loads from another site (CORS allows it)`, url);
      return data;
    } catch (error) {
      this.verdict(section, false, `${what} loads from another site`, `${url}: ${error.message}. The server is down, or it sends no Access-Control-Allow-Origin header.`);
      return null;
    }
  }

  checkShape(section, schemaName, value, label) {
    if (value?.error) {
      this.verdict(section, false, label, value.error);
      return false;
    }
    const problems = check(SCHEMAS[schemaName], value);
    this.verdict(section, problems.length === 0, label, problems.length ? problems.slice(0, 4).join("; ") : `matches ${schemaName}`);
    return problems.length === 0;
  }

  section(title) {
    const box = this.el("section", "", "result-section");
    box.append(this.el("h2", title));
    const list = this.el("ul", "", "checks");
    box.append(list);
    this.out.append(box);
    return list;
  }

  verdict(list, ok, label, detail, level = "fail") {
    const kind = ok ? "pass" : level;
    this.counts[kind] += 1;
    const item = this.el("li", "", kind);
    item.append(this.el("span", { pass: "Pass", warn: "Note", fail: "Fail" }[kind], "tag"), this.el("strong", label));
    if (detail) item.append(this.el("span", detail, "detail"));
    list.append(item);
  }

  finish() {
    const { pass, warn, fail } = this.counts;
    this.summary.textContent = fail
      ? `${fail} check${fail === 1 ? "" : "s"} failed, ${pass} passed, ${warn} note${warn === 1 ? "" : "s"}.`
      : `All ${pass} checks passed${warn ? `, with ${warn} note${warn === 1 ? "" : "s"}` : ""}. This site follows ${PROFILE}.`;
    this.summary.className = `summary ${fail ? "fail" : "pass"}`;
  }

  el(tag, text, className = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}

new Tester(document.querySelector("#tester-form"), document.querySelector("#results"));
