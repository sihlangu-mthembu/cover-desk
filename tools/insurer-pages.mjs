// HTML for an insurer site, made from its data file. Everything a visitor or a bridge
// reads is plain HTML; the page script only adds behaviour.

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const AREAS = [["old_town", "Old Town"], ["harbourside", "Harbourside"], ["hillcrest", "Hillcrest"], ["saltmarsh", "Saltmarsh"]];

/** A small mark for each brand: two letters on the brand colour. */
export function logo(d, size = 36) {
  const letters = d.id === "merrow-vale" ? "M&V" : d.short.slice(0, 1);
  const font = d.id === "pebbl" ? "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" : "Georgia, 'Iowan Old Style', serif";
  const shape = d.id === "pebbl"
    ? `<circle cx="18" cy="18" r="17" fill="${d.colors.primary}"/>`
    : d.id === "merrow-vale"
      ? `<rect x="1" y="1" width="34" height="34" rx="3" fill="${d.colors.primary}"/><rect x="4" y="4" width="28" height="28" rx="2" fill="none" stroke="${d.colors.accent}" stroke-width="1.2"/>`
      : `<path d="M18 1 L35 9 V20 C35 28 27 34 18 35 C9 34 1 28 1 20 V9 Z" fill="${d.colors.primary}"/>`;
  const fs = letters.length > 1 ? 10.5 : 17;
  return `<svg width="${size}" height="${size}" viewBox="0 0 36 36" aria-hidden="true">${shape}<text x="18" y="${letters.length > 1 ? 22 : 24}" text-anchor="middle" font-family="${font}" font-size="${fs}" font-weight="700" fill="#fff">${esc(letters)}</text></svg>`;
}

function select(name, options, selected) {
  return `<select id="${name}" name="${name}" required>${options.map(([v, l]) => `<option value="${v}"${v === selected ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
}

function incidentFields(prefix) {
  const yesNo = (name, label) => `<div class="field"><label for="${prefix}-${name}">${label}</label><select id="${prefix}-${name}" name="${name}" required><option value="no">No</option><option value="yes">Yes</option></select></div>`;
  return `
      <div class="grid">
        <div class="field"><label for="${prefix}-incident_date">Date of the accident</label><input id="${prefix}-incident_date" name="incident_date" type="date" required></div>
        <div class="field"><label for="${prefix}-incident_time">Time (24-hour)</label><input id="${prefix}-incident_time" name="incident_time" type="time" required></div>
        <div class="field"><label for="${prefix}-area">Where</label><select id="${prefix}-area" name="area" required>${[...AREAS, ["elsewhere", "Outside Kestrel Bay"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
        <div class="field"><label for="${prefix}-vehicles_involved">Vehicles involved</label><input id="${prefix}-vehicles_involved" name="vehicles_involved" type="number" min="1" max="6" value="2" required></div>
      </div>
      <div class="field"><label for="${prefix}-description">What happened</label><textarea id="${prefix}-description" name="description" rows="3" maxlength="500" required placeholder="For example: I was stopped at the lights on Quay Street and a car hit the back of mine."></textarea></div>
      <div class="grid">
        ${yesNo("injuries", "Was anyone hurt?")}
        ${yesNo("police_reference_obtained", "Police case reference?")}
        ${yesNo("drivable", "Can the car be driven?")}
        <div class="field"><label for="${prefix}-fault_view">Who caused it?</label><select id="${prefix}-fault_view" name="fault_view" required><option value="other_driver">The other driver</option><option value="me">I did</option><option value="shared">Both of us</option><option value="unsure">Not sure</option></select></div>
      </div>
      <p class="field-error" data-for="incident" role="alert" hidden></p>`;
}

function field(prefix, name, label, type = "text", extra = "") {
  return `<div class="field"><label for="${prefix}-${name}">${label}</label><input id="${prefix}-${name}" name="${name}" type="${type}" ${extra}><p class="field-error" data-for="${name}" hidden></p></div>`;
}

function head(d, title) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(d.tagline)} A fictional insurer in the Cover Desk demo for the Open Agentic Web Challenge.">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="styles.css">`;
}

function header(d, here = "") {
  return `<header class="site-header">
  <a class="brand" href="./">${logo(d)}<span>${esc(d.name)}</span></a>
  <nav aria-label="Main">
    <a href="./#cover">Cover</a>
    <a href="./#quote">Get a quote</a>
    <a href="./wording.html"${here === "wording" ? ' aria-current="page"' : ""}>Policy wording</a>
    <a href="./#claim">Claims</a>
    <a href="./#assistant">Ask ${esc(d.short)}</a>
  </nav>
</header>
<p class="demo-banner">Demo: ${esc(d.name)} is a fictional insurer made for the Open Agentic Web Challenge. Nothing here is a real insurance offer, and no real claim is made.</p>`;
}

function footer(d, networkUrl) {
  return `<footer class="site-footer">
  <p><strong>${esc(d.name)}</strong>, Kestrel Bay. ${esc(d.claimsContact)}.</p>
  <p>Agent network for other sites: <code>${esc(networkUrl)}</code>. It follows the <a href="https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md">open agentic web spec</a> and the Open Cover profile.</p>
  <p class="muted">Part of the Cover Desk demo. Fictional company, fictional prices.</p>
</footer>`;
}

export function insurerIndex(d, networkUrl) {
  const benefits = d.benefits.map((b) => `<li class="${b.included ? "yes" : "no"}"><span class="tick" aria-hidden="true">${b.included ? "✓" : "✕"}</span><div><strong>${esc(b.name)}</strong> <span class="badge">${b.included ? "Included" : "Not included"}</span><br>${esc(b.detail)} <a href="./wording.html#clause-${b.clause}">Clause ${b.clause}</a></div></li>`).join("\n        ");
  const e = d.excess;
  const rows = [
    ["Any claim for damage to your car", e.basic],
    [`Extra, when the driver is under ${e.young.under}`, e.young],
    [`Extra, when the driver has held a licence under ${e.inexperienced.underYears} years`, e.inexperienced],
    ["Glass-only claim, instead of the basic excess", e.windscreen],
    ["Extra, on a theft claim", e.theft],
    ...(e.unnamedDriver ? [["Extra, when a driver not named on the policy was driving", e.unnamedDriver]] : []),
  ].map(([label, x]) => `<tr><td>${esc(label)}</td><td class="num">$${x.amount}</td><td><a href="./wording.html#clause-${x.clause}">${x.clause}</a></td></tr>`).join("\n          ");
  const unnamedNote = e.unnamedDriver ? "" : `<p class="warning">Only drivers named on the policy are covered. Anyone else driving your car is not covered at all (<a href="./wording.html#clause-5.1">clause 5.1</a>).</p>`;
  return `${head(d, `${d.product} | ${d.name}`)}
<script type="module" src="js/app.js"></script>
<script type="module" src="site.js"></script>
</head>
<body class="insurer insurer-${d.id}">
${header(d)}
<main>
  <section class="hero">
    <h1>${esc(d.product)}</h1>
    <p class="lead">${esc(d.tagline)}</p>
    <p>${esc(d.about)}</p>
    <p class="hero-actions"><a class="button" href="#quote">Get a quote</a> <a class="button secondary" href="#claim">Make a claim</a></p>
  </section>

  <section id="cover" aria-labelledby="cover-heading">
    <h2 id="cover-heading">What the cover includes</h2>
    <ul class="benefits">
        ${benefits}
    </ul>
    <h3>Excesses</h3>
    <p>The excess is the part of a claim you pay yourself. Some add together: a young, new driver pays the basic excess plus both extras.</p>
    <table class="excess-table">
      <thead><tr><th scope="col">When</th><th scope="col">You pay</th><th scope="col">Clause</th></tr></thead>
      <tbody>
          ${rows}
      </tbody>
    </table>
    ${unnamedNote}
    <p><a href="./wording.html">Read the full policy wording</a></p>
  </section>

  <section id="quote" aria-labelledby="quote-heading">
    <h2 id="quote-heading">Get a quote</h2>
    <p>Prices come from our published rates. We never ask for your name to quote.</p>
    <form id="quote-form" class="panel">
      <div class="grid">
        <div class="field"><label for="driver_age">Your age</label><input id="driver_age" name="driver_age" type="number" min="17" max="90" value="23" required></div>
        <div class="field"><label for="years_licensed">Years with a full licence</label><input id="years_licensed" name="years_licensed" type="number" min="0" max="73" value="4" required></div>
        <div class="field"><label for="area">Where the car stays at night</label>${select("area", AREAS, "old_town")}</div>
        <div class="field"><label for="parking">Parking</label>${select("parking", [["garage", "Locked garage"], ["driveway", "Driveway"], ["street", "On the street"]], "street")}</div>
        <div class="field"><label for="car_value">Car value ($)</label><input id="car_value" name="car_value" type="number" min="2000" max="150000" step="500" value="14000" required></div>
        <div class="field"><label for="km_per_month">Km a month</label><input id="km_per_month" name="km_per_month" type="number" min="0" max="10000" step="50" value="600" required></div>
        <div class="field"><label for="extra_drivers">Other drivers</label>${select("extra_drivers", [["none", "Only me"], ["named", "People named on the policy"], ["unnamed_sometimes", "Sometimes someone not named"]], "none")}</div>
        <div class="field"><label for="car_use">Use</label>${select("car_use", [["private", "Private only"], ["commuting", "Private and commuting"], ["business", "Business, such as deliveries"]], "commuting")}</div>
      </div>
      <button type="submit">Get my quote</button>
    </form>
    <div id="quote-result" class="panel result" aria-live="polite"></div>
  </section>

  <section id="claim" aria-labelledby="claim-heading">
    <h2 id="claim-heading">Claims</h2>
    <p>${esc(d.claimsContact)}. Please tell us within ${d.claimReportDays} days of an accident (<a href="./wording.html#clause-6.1">clause 6.1</a>).</p>
    <div class="two-col">
      <form id="claim-form" class="panel" novalidate>
        <h3>Make a claim on your ${esc(d.short)} policy</h3>
        ${incidentFields("c")}
        <fieldset>
          <legend>Your details</legend>
          ${field("c", "policyNumber", `Policy number (demo: ${esc(d.demoPolicy)})`, "text", 'autocomplete="off" maxlength="12" required')}
          ${field("c", "fullName", "Full name", "text", 'autocomplete="name" maxlength="80" required')}
          ${field("c", "phone", "Phone", "tel", 'autocomplete="tel" maxlength="20" required')}
          ${field("c", "policeReference", "Police case reference, if any", "text", 'autocomplete="off" maxlength="30"')}
        </fieldset>
        <button type="submit">Send my claim</button>
      </form>
      <form id="notice-form" class="panel" novalidate>
        <h3>Hit by a ${esc(d.short)} driver? Tell us</h3>
        ${incidentFields("n")}
        <fieldset>
          <legend>Your details</legend>
          ${field("n", "fullName", "Full name", "text", 'autocomplete="name" maxlength="80" required')}
          ${field("n", "phone", "Phone", "tel", 'autocomplete="tel" maxlength="20" required')}
          ${field("n", "yourInsurer", "Your own insurer", "text", 'maxlength="80" required')}
          ${field("n", "yourReference", "Your insurer's claim reference, if any", "text", 'maxlength="30"')}
        </fieldset>
        <button type="submit">Send the notice</button>
      </form>
    </div>
    <h3>Made in this browser</h3>
    <div id="claims-list"></div>
  </section>

  <section id="assistant" class="assistant" aria-labelledby="assistant-heading">
    <h2 id="assistant-heading">Ask ${esc(d.short)}</h2>
    <p>Ask about prices, excesses, what is and isn't covered, or how to claim. Answers come from our published rates and policy wording, with clause numbers. It can fill in the accident part of the claim form; you add your own details.</p>
    <p class="assistant-note">Your messages and this page's data go to the AI provider in the settings below. You confirm anything that cannot be undone before it happens.</p>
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
</main>
${footer(d, networkUrl)}
</body>
</html>
`;
}

export function insurerWording(d, networkUrl) {
  const sections = {
    1: "Who is covered", 2: "What we cover", 3: "Excesses", 4: "Benefits", 5: "What we do not cover", 6: "Claims", 7: "Cancelling",
  };
  let out = "";
  let current = "";
  for (const c of d.wording) {
    const s = c.id.split(".")[0];
    if (s !== current) {
      if (current) out += "\n    </section>";
      out += `\n    <section aria-labelledby="sec-${s}"><h2 id="sec-${s}">${s}. ${esc(sections[s] || "")}</h2>`;
      current = s;
    }
    out += `\n      <article class="clause" id="clause-${c.id}"><h3><span class="clause-id">${c.id}</span> ${esc(c.title)}</h3><p>${esc(c.text)}</p></article>`;
  }
  out += "\n    </section>";
  return `${head(d, `Policy wording | ${d.name}`)}
</head>
<body class="insurer insurer-${d.id}">
${header(d, "wording")}
<main class="wording">
  <h1>${esc(d.product)}: policy wording</h1>
  <p class="lead">The full terms of the policy. Each clause has a number, so answers from our assistant and from comparison sites can point to the exact words.</p>${out}
</main>
${footer(d, networkUrl)}
</body>
</html>
`;
}

export function favicon(d) {
  return logo(d, 64).replace('aria-hidden="true"', 'xmlns="http://www.w3.org/2000/svg"');
}
