// Build Cover Desk for one environment. Called by tools/build.mjs.
import { cp, mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { siteJs } from "../tools/build.mjs";

const NETWORK = "cover_desk";
const AGENT = "cover_desk_assistant";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function buildCoverDesk({ env, out, root, skill, origins, proxy, insurers, runNetworkBuild, headersFile, otari, model }) {
  const src = join(root, "cover-desk");
  const origin = origins["cover-desk"];
  const list = [];
  for (const id of insurers) {
    const d = (await import(pathToFileURL(join(root, "kit/data", `${id}.js`)).href)).default;
    list.push({ id, name: d.name, short: d.short, url: `${origins[id]}/${d.network}`, home: `${origins[id]}/`, network: d.network, colour: d.colors.primary, tagline: d.tagline });
  }
  await mkdir(join(out, "js"), { recursive: true });
  await cp(join(skill, "runtime"), join(out, "runtime"), { recursive: true });
  for (const file of ["desk.js", "demo-run.js", "scripted-model.js"]) await cp(join(src, "js", file), join(out, "js", file));
  await cp(join(src, "site-actions.js"), join(out, "site-actions.js"));
  await cp(join(src, "styles.css"), join(out, "styles.css"));
  await cp(join(src, "favicon.svg"), join(out, "favicon.svg"));
  await cp(join(root, "open-cover/open-cover.js"), join(out, "js/open-cover.js"));
  await writeFile(join(out, "js/insurers.js"), `// The insurers Cover Desk asks, with their agent network addresses. Made by the build.\nexport const INSURERS = ${JSON.stringify(list.map(({ id, name, short, url, home }) => ({ id, name, short, url, home })), null, 2)};\n`);
  await writeFile(join(out, "index.html"), page(list, `${origin}/${NETWORK}`));
  await writeFile(join(out, "site.js"), await siteJs("I can compare Halvane Mutual, Merrow & Vale and Pebbl on your profile, by what they cover, not only price. After an accident, I can file your claim and notify the other driver's insurer, each in that insurer's own window.", "./js/desk.js"));
  await writeFile(join(out, `${NETWORK}.hocon`), await network(list, skill, model));
  await writeFile(join(out, "agent-manifest.json"), JSON.stringify(manifest(list, proxy, otari), null, 2) + "\n");
  await writeFile(join(out, "links.json"), JSON.stringify({ version: 1, networks: { [NETWORK]: {} } }, null, 2) + "\n");
  // The Open Cover profile: spec page, schemas and tester, published with Cover Desk.
  await mkdir(join(out, "open-cover/schemas"), { recursive: true });
  const oc = await import(pathToFileURL(join(root, "open-cover/open-cover.js")).href);
  for (const [name, schema] of Object.entries(oc.SCHEMAS)) {
    await writeFile(join(out, "open-cover/schemas", `${name}.json`), JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", $id: `${origin}/open-cover/schemas/${name}.json`, title: `Open Cover 0.1: ${name}`, ...schema }, null, 2) + "\n");
  }
  // Pages may use {{EXAMPLES}} (tester buttons for the three insurers) and {{ORIGIN}}.
  const examples = list.map((i) => `<button type="button" data-example="${esc(i.url)}">${esc(i.name)}</button>`).join(" ");
  for (const file of await readdir(join(root, "open-cover/site")).catch(() => [])) {
    const from = join(root, "open-cover/site", file);
    if (file.endsWith(".html")) {
      const html = (await readFile(from, "utf8")).replaceAll("{{EXAMPLES}}", examples).replaceAll("{{ORIGIN}}", esc(origin));
      await writeFile(join(out, "open-cover", file), html);
    } else await cp(from, join(out, "open-cover", file), { recursive: true });
  }
  await cp(join(root, "open-cover/open-cover.js"), join(out, "open-cover/open-cover.js"));
  runNetworkBuild(out, NETWORK);
  await writeFile(join(out, "_headers"), (await headersFile(NETWORK, out)) + "/open-cover/schemas/*\n  Access-Control-Allow-Origin: *\n/open-cover/open-cover.js\n  Access-Control-Allow-Origin: *\n");
}

function page(list, networkUrl) {
  const areas = [["old_town", "Old Town"], ["harbourside", "Harbourside"], ["hillcrest", "Hillcrest"], ["saltmarsh", "Saltmarsh"]];
  const opts = (pairs, selected) => pairs.map(([v, l]) => `<option value="${v}"${v === selected ? " selected" : ""}>${esc(l)}</option>`).join("");
  const insurerOpts = `<option value="">Choose</option>${list.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join("")}<option value="other">Another insurer</option><option value="unknown">I don't know</option>`;
  const yesNo = (name, label) => `<div class="field"><label for="i-${name}">${label}</label><select id="i-${name}" name="${name}"><option value="">Choose</option><option value="no">No</option><option value="yes">Yes</option></select></div>`;
  const cards = list.map((i) => `<li style="--brand:${i.colour}"><a href="${esc(i.home)}"><strong>${esc(i.name)}</strong></a><span>${esc({ halvane: "Lowest price, higher excesses, named drivers only", "merrow-vale": "Low excess, courtesy car, roadside help", pebbl: "Pay per kilometre, claims online only" }[i.id] || i.tagline)}</span></li>`).join("\n        ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cover Desk: compare car cover by the small print</title>
<meta name="description" content="Cover Desk compares car insurance by what it covers, not only price, and helps after an accident. An open agentic website for the Open Agentic Web Challenge, with fictional insurers.">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="styles.css">
<script type="module" src="js/desk.js"></script>
<script type="module" src="site.js"></script>
<script type="module" src="js/demo-run.js"></script>
</head>
<body>
<header class="site-header">
  <a class="brand" href="./"><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><rect x="1" y="1" width="32" height="32" rx="7" fill="#20243a"/><path d="M8 11h18M8 17h11M8 23h14" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M7 17h13" stroke="#ffd84d" stroke-width="6" stroke-linecap="round" opacity=".55"/></svg><span>Cover Desk</span></a>
  <nav aria-label="Main">
    <a href="#profile">Your profile</a>
    <a href="#compare">Compare</a>
    <a href="#accident">After an accident</a>
    <a href="#assistant">Ask the desk</a>
    <a href="open-cover/">Open Cover</a>
  </nav>
</header>
<p class="demo-banner">Demo for the Open Agentic Web Challenge. The three insurers are fictional; no real insurance is sold and no real claim is made.</p>
<main>
  <section class="hero">
    <h1>Compare car cover by the <mark>small print</mark>, not just the price.</h1>
    <p class="lead">Cover Desk asks each insurer's own assistant for a quote and the exact clauses behind it, then shows you what you would really pay when something goes wrong. After an accident, it files with each insurer in that insurer's own window.</p>
    <ol class="steps">
      <li><strong>Fill in your profile.</strong> Rating facts only. Never your name.</li>
      <li><strong>Ask the desk to compare.</strong> You approve each insurer before it is contacted.</li>
      <li><strong>Read the small print side by side.</strong> Every figure points to its clause.</li>
    </ol>
  </section>

  <section id="insurers" aria-labelledby="insurers-heading">
    <h2 id="insurers-heading">The insurers it asks</h2>
    <ul class="insurer-cards">
        ${cards}
    </ul>
    <p class="muted">Each runs its own agentic website on its own address. Cover Desk loads their assistants into your browser only after you allow it.</p>
  </section>

  <section id="profile" aria-labelledby="profile-heading">
    <h2 id="profile-heading">Your profile</h2>
    <p>Insurers price cover on these facts. Cover Desk sends them nothing else: no name, ID, address or policy number. Your answers stay in this browser.</p>
    <form id="profile-form" class="panel">
      <div class="grid">
        <div class="field"><label for="p-driver_age">Your age</label><input id="p-driver_age" name="driver_age" type="number" min="17" max="90" placeholder="for example 23"></div>
        <div class="field"><label for="p-years_licensed">Years with a full licence</label><input id="p-years_licensed" name="years_licensed" type="number" min="0" max="73"></div>
        <div class="field"><label for="p-area">Where the car stays at night</label><select id="p-area" name="area"><option value="">Choose</option>${opts(areas)}</select></div>
        <div class="field"><label for="p-parking">Parking</label><select id="p-parking" name="parking"><option value="">Choose</option>${opts([["garage", "Locked garage"], ["driveway", "Driveway"], ["street", "On the street"]])}</select></div>
        <div class="field"><label for="p-car_value">Car value ($)</label><input id="p-car_value" name="car_value" type="number" min="2000" max="150000" step="500"></div>
        <div class="field"><label for="p-km_per_month">Km a month</label><input id="p-km_per_month" name="km_per_month" type="number" min="0" max="10000" step="50"></div>
        <div class="field"><label for="p-extra_drivers">Other drivers</label><select id="p-extra_drivers" name="extra_drivers"><option value="">Choose</option>${opts([["none", "Only me"], ["named", "People named on the policy"], ["unnamed_sometimes", "Sometimes someone not named"]])}</select></div>
        <div class="field"><label for="p-car_use">Use</label><select id="p-car_use" name="car_use"><option value="">Choose</option>${opts([["private", "Private only"], ["commuting", "Private and commuting"], ["business", "Business, such as deliveries"]])}</select></div>
      </div>
      <fieldset class="priorities">
        <legend>What matters most to you?</legend>
        <label><input type="checkbox" name="priority" value="lowest_price"> The lowest price</label>
        <label><input type="checkbox" name="priority" value="low_excess"> A low excess</label>
        <label><input type="checkbox" name="priority" value="courtesy_car"> A courtesy car</label>
        <label><input type="checkbox" name="priority" value="roadside"> Roadside help</label>
        <label><input type="checkbox" name="priority" value="other_drivers"> Letting others drive</label>
      </fieldset>
      <button type="submit">Ask the desk to compare</button>
    </form>
  </section>

  <section id="compare" aria-labelledby="compare-heading">
    <h2 id="compare-heading">Your comparison</h2>
    <div id="comparison" aria-live="polite"></div>
  </section>

  <section id="accident" aria-labelledby="accident-heading">
    <h2 id="accident-heading">After an accident</h2>
    <p>First make sure everyone is safe. Then note what happened here. The desk can file your claim with your insurer and tell the other driver's insurer, each in that insurer's own window, where you type your name and policy number yourself.</p>
    <form id="incident-form" class="panel">
      <div class="grid">
        <div class="field"><label for="i-incident_date">Date</label><input id="i-incident_date" name="incident_date" type="date"></div>
        <div class="field"><label for="i-incident_time">Time (24-hour)</label><input id="i-incident_time" name="incident_time" type="time"></div>
        <div class="field"><label for="i-area">Where</label><select id="i-area" name="area"><option value="">Choose</option>${opts([...areas, ["elsewhere", "Outside Kestrel Bay"]])}</select></div>
        <div class="field"><label for="i-vehicles_involved">Vehicles involved</label><input id="i-vehicles_involved" name="vehicles_involved" type="number" min="1" max="6"></div>
      </div>
      <div class="field"><label for="i-description">What happened</label><textarea id="i-description" name="description" rows="3" maxlength="500" placeholder="No names, plates or phone numbers here. For example: I was stopped at the lights on Quay Street and a car hit the back of mine."></textarea></div>
      <div class="grid">
        ${yesNo("injuries", "Was anyone hurt?")}
        ${yesNo("police_reference_obtained", "Police case reference?")}
        ${yesNo("drivable", "Can your car be driven?")}
        <div class="field"><label for="i-fault_view">Who caused it?</label><select id="i-fault_view" name="fault_view"><option value="">Choose</option>${opts([["other_driver", "The other driver"], ["me", "I did"], ["shared", "Both of us"], ["unsure", "Not sure"]])}</select></div>
        <div class="field"><label for="i-your_insurer">Your insurer</label><select id="i-your_insurer" name="your_insurer">${insurerOpts}</select></div>
        <div class="field"><label for="i-other_insurer">The other driver's insurer</label><select id="i-other_insurer" name="other_insurer">${insurerOpts}</select></div>
      </div>
      <button type="submit">Ask the desk for help</button>
    </form>
  </section>

  <section id="assistant" class="assistant" aria-labelledby="assistant-heading">
    <h2 id="assistant-heading">Ask the desk</h2>
    <p>Ask it to compare the insurers on your profile, to explain a difference, or to help after an accident. It asks you before contacting each insurer, and shows you exactly what it will send.</p>
    <p class="assistant-note">The chat runs free on Cloudflare's own AI, a limited amount each day; you can add your own key in the settings below. Insurers get only the short request shown on each consent card.</p>
    <p id="assistant-status" role="status">Connecting the assistant… If this message stays, the assistant could not load. You can still use the page directly.</p>
    <div id="agent-app">
      <div data-ns-slot="header"></div>
      <div class="assistant-panels">
        <div data-ns-slot="chat"></div>
        <div data-ns-slot="agents"></div>
      </div>
      <div data-ns-slot="settings"></div>
    </div>
  </section>

  <section id="open-cover" aria-labelledby="oc-heading">
    <h2 id="oc-heading">Built on Open Cover</h2>
    <p>The three insurers speak the same language: <a href="open-cover/">Open Cover</a>, a small open profile for car insurance on the agentic web. One shape for quotes, clauses and accident filings, with no field that could carry who you are. Any insurer that follows it can join, and <a href="open-cover/tester.html">the tester</a> checks a live site against it.</p>
  </section>
</main>
<footer class="site-footer">
  <p><strong>Cover Desk</strong> sells no insurance and gives no financial advice. It compares published cover.</p>
  <p>Agent network for other sites: <code>${esc(networkUrl)}</code>. It follows the <a href="https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md">open agentic web spec</a>.</p>
</footer>
</body>
</html>
`;
}

async function network(list, skill, model) {
  const template = await readFile(join(skill, "templates/network.hocon"), "utf8");
  const partnerRules = template.match(/"partner_rules": """([\s\S]*?)"""/)[1].replace("website_<read_action>", "website_get_driver_profile");
  const grounding = template.match(/"grounding_rules": """([\s\S]*?)"""/)[1]
    .replace(/TODO: list what this site cannot do[^\n]*\n/, "Cover Desk sells no insurance, holds no policies, cannot check a claim's progress and gives no legal or financial advice. The three insurers are fictional, for this demo.\n")
    .replace("website_<read_action>", "website_get_driver_profile");
  const cruse = template.match(/"cruse_rules": """([\s\S]*?)"""/)[1];
  const labels = Object.fromEntries(list.map((i) => [i.url, i.name]));
  const toolNames = list.map((i) => i.network).join(", ");
  const doc = {
    metadata: {
      description: "Compare comprehensive car cover from three insurers by what it covers, not only price, and get help after an accident, filing with each insurer in its own window.",
      sample_queries: [
        "Compare the three insurers on my profile. I care most about a low excess.",
        "Which insurer lets someone else drive my car now and then, and what would it cost me?",
        "Is a courtesy car worth paying more for on my profile?",
        "I was rear-ended today. Please file my claim and tell the other driver's insurer.",
        "Can you buy the cheapest policy for me?",
      ],
    },
    llm_config: { model_name: model },
    max_steps: 12,
    cruse: { version: 1 },
    link_labels: labels,
    commondefs: {
      replacement_strings: {
        site_name: "Cover Desk",
        grounding_rules: grounding,
        partner_rules: partnerRules,
        cruse_rules: cruse,
      },
    },
    tools: [{
      name: AGENT,
      function: {
        description: "Compares car cover from three insurers by what it covers, and helps after an accident by filing with each insurer in its own window.",
        parameters: { type: "object", properties: { request: { type: "string", description: "The request in plain language." } }, required: ["request"] },
      },
      instructions: `
You are the assistant on the {site_name} website. You help drivers compare comprehensive car cover from three insurers by what it covers, not only price, and help after an accident.
{grounding_rules}
How to work:
- To compare: read the profile and ask for anything missing. Then call each insurer tool (${toolNames}) once, all in the same reply, as tool calls (never write the requests out as text), each with a request shaped like "Car quote: age 23, licensed 4 years, area old_town, car value 14000, parking street, 600 km/month, other drivers none, use commuting. Premium, my excess, courtesy car, exclusions, clauses." but with the profile's own values. Show one table, say which fits the visitor's priorities and why with clause numbers, then save the comparison. Say it is not financial advice.
- After an accident: read the incident notes and ask for anything missing. Call the visitor's insurer with "File a claim. INCIDENT " and, if another insurer's driver was involved, that insurer with "Third-party notice. INCIDENT ", each followed by the incident object from the notes copied exactly as JSON. Give each reference and next step.
{partner_rules}
{cruse_rules}
`,
      tools: list.map((i) => i.url),
    }],
  };
  const body = JSON.stringify(doc, null, 4).replace(/"(instructions|grounding_rules|partner_rules|cruse_rules)": "((?:[^"\\]|\\.)*)"/g, (_, key, value) => `"${key}": """${JSON.parse(`"${value}"`)}"""`);
  return `# Cover Desk assistant. Source of truth for ${NETWORK}.network.json, made by cover-desk/build-site.mjs.\n${body}\n`;
}

function manifest(list, proxy, otari) {
  const origins = [...new Set(list.map((i) => new URL(i.url).origin))];
  return {
    brand: "Cover Desk Assistant",
    networks: [{
      name: NETWORK,
      front_man: AGENT,
      hocon: `./${NETWORK}.network.json`,
      description: "Compare car cover from three insurers by what it covers, and get help after an accident. A demo with fictional insurers.",
      tags: ["agentified-website", "insurance", "comparison", "open-cover/0.1"],
      sample_queries: [
        "Compare the three insurers on my profile. I care most about a low excess.",
        "Which insurer lets someone else drive my car now and then, and what would it cost me?",
        "Is a courtesy car worth paying more for on my profile?",
        "I was rear-ended today. Please file my claim and tell the other driver's insurer.",
        "Can you buy the cheapest policy for me?",
      ],
    }],
    llm_router: proxy
      ? { base_url: proxy, publisher_funded: true, mock: false, byok_router: otari }
      : { base_url: otari, mock: false, byok_router: otari },
    allowed_peers: origins,
    peer_policy: { mode: "closed", deny_origins: [], note: "Calls the three insurer sites in allowed_peers, each only after the visitor agrees on a consent card." },
    agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network: NETWORK, front_man: AGENT, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: "#20243a" },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network: NETWORK, front_man: AGENT, aliases: [NETWORK, AGENT], url: NETWORK }],
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: {
      version: 1,
      module: "./site-actions.js",
      bridge: "./bridge/action-bridge.html",
      agentTools: ["get_driver_profile", "get_incident_notes", "save_comparison"],
    },
  };
}
