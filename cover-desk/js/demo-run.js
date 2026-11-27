// "Watch a demo run": the whole Cover Desk flow with no AI model and no key.
//
// While a demo run is on, the chat's model calls are answered in this browser by the
// scripted model (scripted-model.js) instead of an AI provider. Everything else is real:
// the consent cards, the insurers' quotes from their own sites, the filing windows on the
// insurers' origins. Nothing is sent to any AI provider during a demo run.
import { decide, sseText } from "./scripted-model.js";

const PROFILE = { driver_age: "23", years_licensed: "4", area: "old_town", parking: "street", car_value: "14000", km_per_month: "600", extra_drivers: "none", car_use: "commuting" };
const INCIDENT = { incident_time: "08:15", area: "harbourside", vehicles_involved: "2", description: "I was stopped at the lights on Quay Street and the car behind hit the back of mine.", injuries: "no", police_reference_obtained: "yes", drivable: "yes", fault_view: "other_driver", your_insurer: "merrow-vale", other_insurer: "halvane" };
const ASK_COMPARE = "Compare the three insurers on my profile. I care most about a low excess.";
const ASK_ACCIDENT = "I was rear-ended today. Please file my claim and tell the other driver's insurer.";

export class DemoRun {
  constructor(doc) {
    this.doc = doc;
    this.on = false;
  }

  /** Add the demo controls to the assistant section and answer model calls while on. */
  mount() {
    const section = this.doc.querySelector("#assistant");
    if (!section) return;
    const box = this.el("div", "", "demo-run");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Demo run");
    const intro = this.el("p", "", "demo-run-intro");
    intro.append(this.el("strong", "No key? Watch a demo run. "), "Scripted answers stand in for the AI; the consent cards, the insurers' quotes and the filing windows are real. Nothing goes to an AI provider.");
    const compare = this.button("Demo: compare the insurers", () => this.compare());
    const accident = this.button("Demo: after an accident", () => this.accident());
    this.stopButton = this.button("Stop the demo run", () => this.stop(), "secondary");
    this.stopButton.hidden = true;
    this.state = this.el("p", "", "demo-run-state");
    this.state.setAttribute("role", "status");
    box.append(intro, compare, accident, this.stopButton, this.state);
    const app = section.querySelector("#agent-app");
    section.insertBefore(box, app);
    this.patchFetch();
  }

  patchFetch() {
    const real = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input?.url || String(input);
      const method = (init.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
      if (!this.on || method !== "POST" || !/\/chat\/completions$/.test(url)) return real(input, init);
      const body = JSON.parse(typeof init.body === "string" ? init.body : "{}");
      const { plan } = decide(body);
      await new Promise((r) => setTimeout(r, 400));
      return new Response(sseText(plan, body.model || "scripted-demo"), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    };
  }

  start() {
    this.on = true;
    this.watchBadge();
    this.stopButton.hidden = false;
    this.state.textContent = "Demo run is on: answers are scripted. Allow each consent card to continue.";
  }

  stop() {
    this.on = false;
    this.stopButton.hidden = true;
    this.state.textContent = "Demo run is off. The chat uses the AI model again.";
  }

  compare() {
    this.start();
    this.fill("#profile-form", PROFILE);
    const low = this.doc.querySelector('#profile-form input[value="low_excess"]');
    if (low && !low.checked) {
      low.checked = true;
      low.dispatchEvent(new Event("change", { bubbles: true }));
    }
    this.send(ASK_COMPARE);
  }

  accident() {
    this.start();
    this.doc.querySelector("#ns-newchat")?.click();
    this.fill("#incident-form", { incident_date: new Date().toISOString().slice(0, 10), ...INCIDENT });
    this.send(ASK_ACCIDENT);
  }

  /** Keep the chat's model badge honest during a demo run: no model is answering. */
  watchBadge() {
    if (this.badgeWatch) return;
    const label = "\u25CF Demo run: scripted, no AI";
    const fix = () => {
      const badge = this.doc.querySelector(".ns-llmbadge");
      if (this.on && badge && badge.textContent !== label) {
        badge.textContent = label;
        badge.title = "A demo run answers in this browser with a script. Stop the demo run to use the AI model.";
      }
    };
    this.badgeWatch = new MutationObserver(fix);
    this.badgeWatch.observe(this.doc.querySelector("#agent-app") || this.doc.body, { subtree: true, childList: true, characterData: true });
    fix();
  }

  fill(selector, values) {
    const form = this.doc.querySelector(selector);
    if (!form) return;
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements[name];
      if (!field || field.value === value) continue;
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  send(text) {
    const input = this.doc.querySelector("#ns-input");
    const send = this.doc.querySelector("#ns-send");
    if (!input || !send) {
      this.state.textContent = "The assistant has not loaded yet. Wait a moment and try again.";
      return;
    }
    this.doc.querySelector("#assistant")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      send.click();
    }, 250);
  }

  button(label, onClick, kind = "") {
    const b = this.el("button", label, kind);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  el(tag, text, className = "") {
    const node = this.doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}

if (typeof document !== "undefined" && document.querySelector("#assistant")) {
  new DemoRun(document).mount();
}
