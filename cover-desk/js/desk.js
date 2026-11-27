// Cover Desk's page: the driver profile, the comparison and the accident notes.
// The page's own forms and the assistant's site actions call the same methods on
// App.page. Nothing here is sent anywhere by the page itself; the assistant reads it
// with its read actions and sends insurers only rating facts, after a consent card.
import { AREAS, PARKING, EXTRA_DRIVERS, CAR_USE, FAULT_VIEW } from "./open-cover.js";
import { INSURERS } from "./insurers.js";

const PROFILE_FIELDS = ["driver_age", "years_licensed", "area", "car_value", "parking", "km_per_month", "extra_drivers", "car_use"];
const INTEGER_FIELDS = new Set(["driver_age", "years_licensed", "car_value", "km_per_month", "vehicles_involved"]);
const PRIORITIES = {
  lowest_price: "The lowest price",
  low_excess: "A low excess",
  courtesy_car: "A courtesy car while mine is repaired",
  roadside: "Roadside help",
  other_drivers: "Letting other people drive",
};
const INCIDENT_FIELDS = ["incident_date", "incident_time", "area", "description", "vehicles_involved", "injuries", "police_reference_obtained", "drivable", "fault_view"];
const BOOLEAN_FIELDS = new Set(["injuries", "police_reference_obtained", "drivable"]);
const STORE = "cover-desk-demo:desk";

export class DeskPage {
  constructor(doc) {
    this.doc = doc;
    this.version = 0;
    this.comparison = null;
  }

  mount() {
    const d = this.doc;
    this.restore();
    for (const form of [d.querySelector("#profile-form"), d.querySelector("#incident-form")]) {
      form?.addEventListener("input", () => this.persist());
      form?.addEventListener("change", () => this.persist());
      form?.addEventListener("submit", (event) => {
        event.preventDefault();
        this.persist();
        d.querySelector("#assistant")?.scrollIntoView({ behavior: "smooth" });
        d.querySelector("#ns-input")?.focus({ preventScroll: true });
      });
    }
    const today = new Date().toISOString().slice(0, 10);
    const date = d.querySelector("#incident-form [name=incident_date]");
    if (date) date.max = today;
    this.renderComparison();
  }

  // ---- Read actions ---------------------------------------------------------------------

  /**
   * The rating facts and priorities the visitor entered, with what is still missing.
   *
   * :return: The profile, in the Open Cover quote request shape, plus priorities.
   */
  getProfile() {
    const form = this.doc.querySelector("#profile-form");
    const profile = {};
    const missing = [];
    for (const name of PROFILE_FIELDS) {
      const raw = form.elements[name]?.value.trim() ?? "";
      if (raw === "") {
        missing.push(name);
        continue;
      }
      profile[name] = INTEGER_FIELDS.has(name) ? Number(raw) : raw;
    }
    const priorities = [...form.querySelectorAll("input[name=priority]:checked")].map((box) => box.value);
    return {
      profile,
      missing,
      priorities: priorities.map((p) => PRIORITIES[p]),
      insurers: INSURERS.map((i) => ({ name: i.name, page: i.home })),
      note: "These are rating facts only. The page holds no name, ID, contact or policy number.",
    };
  }

  /**
   * The accident notes, in the Open Cover incident report shape, and which insurers.
   *
   * :return: The incident, what is missing, and the visitor's and the other driver's insurer.
   */
  getIncident() {
    const form = this.doc.querySelector("#incident-form");
    const incident = {};
    const missing = [];
    for (const name of INCIDENT_FIELDS) {
      const raw = form.elements[name]?.value.trim() ?? "";
      if (raw === "") {
        missing.push(name);
        continue;
      }
      if (INTEGER_FIELDS.has(name)) incident[name] = Number(raw);
      else if (BOOLEAN_FIELDS.has(name)) incident[name] = raw === "yes";
      else incident[name] = raw;
    }
    const name = (key) => INSURERS.find((i) => i.id === form.elements[key]?.value)?.name || "unknown";
    return {
      incident,
      missing,
      your_insurer: name("your_insurer"),
      other_driver_insurer: name("other_insurer"),
      note: "No names, plates, phone numbers or policy numbers are kept here; the visitor types those in each insurer's own window.",
    };
  }

  // ---- Write action ---------------------------------------------------------------------

  /**
   * Keep a comparison on the page, so the visitor can read it again.
   *
   * :param args: rows (one per insurer), recommendation and anything left unanswered.
   * :return: {ok, saved_at, version}.
   */
  saveComparison(args) {
    const names = new Set();
    for (const row of args.rows) {
      if (names.has(row.insurer)) {
        return { ok: false, reason: `${row.insurer} appears twice. Give one row per insurer.` };
      }
      names.add(row.insurer);
    }
    this.comparison = { ...args, saved_at: new Date().toISOString() };
    this.version += 1;
    this.persist();
    this.renderComparison();
    this.doc.querySelector("#compare")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return { ok: true, saved_at: this.comparison.saved_at, version: this.version, note: "The comparison is now shown on the page." };
  }

  renderComparison() {
    const box = this.doc.querySelector("#comparison");
    if (!box) return;
    box.replaceChildren();
    const c = this.comparison;
    if (!c) {
      box.append(this.el("p", "No comparison yet. Fill in your profile, then ask the assistant below to compare the three insurers.", "empty"));
      return;
    }
    const money = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const whole = (n) => `$${Number(n).toLocaleString("en-US")}`;
    const table = this.el("table", "", "compare-table");
    const head = this.el("thead", "");
    const hr = this.el("tr", "");
    for (const h of ["Insurer", "Monthly", "Yearly", "Your excess", "Courtesy car", "What to know"]) {
      const th = this.el("th", h);
      th.scope = "col";
      hr.append(th);
    }
    head.append(hr);
    const body = this.el("tbody", "");
    for (const r of c.rows) {
      const tr = this.el("tr", "");
      const insurer = INSURERS.find((i) => i.name === r.insurer);
      const nameCell = this.el("th", "");
      nameCell.scope = "row";
      if (insurer) {
        const a = this.el("a", r.insurer);
        a.href = insurer.home;
        nameCell.append(a);
      } else {
        nameCell.textContent = r.insurer;
      }
      tr.append(nameCell);
      tr.append(this.el("td", money(r.monthly), "num"));
      tr.append(this.el("td", money(r.annual), "num"));
      tr.append(this.el("td", whole(r.total_excess), "num"));
      tr.append(this.el("td", r.courtesy_car ? "Yes" : "No"));
      const points = this.el("td", r.key_points);
      if (r.clauses) {
        points.append(" ");
        points.append(this.el("mark", `Clauses ${r.clauses}`, "clause"));
      }
      tr.append(points);
      body.append(tr);
    }
    table.append(head, body);
    const wrap = this.el("div", "", "table-wrap");
    wrap.append(table);
    box.append(wrap);
    box.append(this.el("p", c.recommendation, "recommendation"));
    if (c.unanswered && !/^\s*(none|n\/a|nothing|-)?\.?\s*$/i.test(c.unanswered)) box.append(this.el("p", `Not found out: ${c.unanswered}`, "muted"));
    box.append(this.el("p", `Saved ${c.saved_at.slice(0, 16).replace("T", " ")} UTC. A comparison of published cover, not financial advice. All insurers here are fictional.`, "muted"));
  }

  // ---- This browser only ----------------------------------------------------------------

  persist() {
    try {
      const forms = {};
      for (const id of ["profile-form", "incident-form"]) {
        const form = this.doc.querySelector(`#${id}`);
        if (!form) continue;
        forms[id] = {};
        for (const el of form.elements) {
          if (!el.name) continue;
          if (el.type === "checkbox") {
            forms[id][`${el.name}:${el.value}`] = el.checked;
          } else {
            forms[id][el.name] = el.value;
          }
        }
      }
      globalThis.localStorage?.setItem(STORE, JSON.stringify({ forms, comparison: this.comparison }));
    } catch {
      // Storage can be off; the page still works for this visit.
    }
  }

  restore() {
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(STORE) || "null");
      if (!saved) return;
      for (const [id, values] of Object.entries(saved.forms || {})) {
        const form = this.doc.querySelector(`#${id}`);
        if (!form) continue;
        for (const el of form.elements) {
          if (!el.name) continue;
          if (el.type === "checkbox") {
            const key = `${el.name}:${el.value}`;
            if (key in values) el.checked = values[key];
          } else if (el.name in values) {
            el.value = values[el.name];
          }
        }
      }
      this.comparison = saved.comparison || null;
    } catch {
      // Ignore a damaged store.
    }
  }

  el(tag, text, className = "") {
    const node = this.doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}

export const VALUES = { AREAS, PARKING, EXTRA_DRIVERS, CAR_USE, FAULT_VIEW, PRIORITIES };

/** The page object. site-actions.js and site.js import this same module. */
export const App = { page: null };

if (typeof document !== "undefined" && document.querySelector("#profile-form")) {
  App.page = new DeskPage(document);
  App.page.mount();
}
