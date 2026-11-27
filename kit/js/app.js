// The insurer page: quote form, claim form, third-party notice form and the claims
// made in this browser. The page's own forms and the assistant's site actions call the
// same methods on App.page, which call the business rules in insurer.js.
import { Insurer, ClaimBook } from "./insurer.js";

const QUOTE_FIELDS = ["driver_age", "years_licensed", "area", "car_value", "parking", "km_per_month", "extra_drivers", "car_use"];
const INTEGER_FIELDS = new Set(["driver_age", "years_licensed", "car_value", "km_per_month", "vehicles_involved"]);
const INCIDENT_FIELDS = ["incident_date", "incident_time", "area", "description", "vehicles_involved", "injuries", "police_reference_obtained", "drivable", "fault_view"];
const BOOLEAN_FIELDS = new Set(["injuries", "police_reference_obtained", "drivable"]);

export class InsurerPage {
  constructor(doc) {
    this.doc = doc;
    this.base = new URL("../", import.meta.url).href;
  }

  /** Wire the page's forms. Safe to call once the document has loaded. */
  mount() {
    const d = this.doc;
    d.querySelector("#quote-form")?.addEventListener("submit", (e) => this.onQuote(e));
    d.querySelector("#claim-form")?.addEventListener("submit", (e) => this.onClaim(e));
    d.querySelector("#notice-form")?.addEventListener("submit", (e) => this.onNotice(e));
    const today = new Date().toISOString().slice(0, 10);
    for (const input of d.querySelectorAll("input[name=incident_date]")) {
      input.max = today;
    }
    this.renderClaims();
  }

  // ---- Operations the assistant shares with the page --------------------------------

  /** Who the insurer is, its contact and links. */
  getFacts() {
    return Insurer.facts(this.base);
  }

  /** Clauses that answer a question. */
  searchWording(query) {
    return Insurer.searchWording(query, this.base);
  }

  /** A quote from the published rates. Changes nothing on the page. */
  getQuote(request) {
    return Insurer.quote(request);
  }

  /**
   * Fill the incident part of the claim form, so the visitor only adds their own details.
   *
   * :param report: The incident, in the Open Cover shape.
   * :return: What was filled, or {ok: false, reason} when the insurer would refuse it.
   */
  prefillClaimForm(report) {
    const problem = Insurer.incidentProblem(report);
    if (problem) {
      return { ok: false, reason: problem };
    }
    const form = this.doc.querySelector("#claim-form");
    for (const name of INCIDENT_FIELDS) {
      const field = form.elements[name];
      if (!field) continue;
      field.value = BOOLEAN_FIELDS.has(name) ? (report[name] ? "yes" : "no") : String(report[name]);
    }
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    form.elements.policyNumber?.focus({ preventScroll: true });
    return {
      ok: true,
      filled: INCIDENT_FIELDS,
      note: "The incident is filled in on this page's claim form. The visitor now types their policy number, name and phone there and sends the form themselves.",
    };
  }

  // ---- The page's own forms ------------------------------------------------------------

  readForm(form, names) {
    const out = {};
    for (const name of names) {
      const field = form.elements[name];
      if (!field) continue;
      const raw = field.value.trim();
      if (INTEGER_FIELDS.has(name)) out[name] = raw === "" ? NaN : Number(raw);
      else if (BOOLEAN_FIELDS.has(name)) out[name] = raw === "yes";
      else out[name] = raw;
    }
    return out;
  }

  onQuote(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const request = this.readForm(form, QUOTE_FIELDS);
    const offer = this.getQuote(request);
    const box = this.doc.querySelector("#quote-result");
    box.replaceChildren();
    if (!offer.ok) {
      box.append(this.el("p", offer.reason, "form-error"));
      return;
    }
    const price = this.el("p", "", "quote-price");
    price.append(this.el("strong", `$${offer.premium.monthly.toFixed(2)} a month`), this.el("span", ` ($${offer.premium.annual.toFixed(2)} a year)`));
    box.append(this.el("h3", `Your quote ${offer.quote_id}`), price, this.el("p", offer.premium.basis, "muted"));
    box.append(this.el("p", `Excess you would pay on an accident claim: $${offer.total_excess_this_driver}.`));
    const list = this.el("ul", "");
    for (const e of offer.excesses.filter((x) => x.applies_to_this_driver)) {
      list.append(this.el("li", `$${e.amount}: ${e.situation} (clause ${e.clause})`));
    }
    box.append(list);
    const flagged = offer.exclusions.filter((x) => x.relevant_to_this_driver);
    for (const x of flagged) {
      box.append(this.el("p", `Please note: ${x.summary} (clause ${x.clause})`, "warning"));
    }
    box.append(this.el("p", `Valid until ${offer.valid_until}. ${offer.assumptions[offer.assumptions.length - 1]}`, "muted"));
  }

  onClaim(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const report = this.readForm(form, INCIDENT_FIELDS);
    const details = this.readForm(form, ["policyNumber", "fullName", "phone", "policeReference"]);
    const problem = Insurer.incidentProblem(report);
    const errors = problem ? { incident: problem } : ClaimBook.claimErrors(details, report);
    if (this.showErrors(form, errors)) return;
    const receipt = ClaimBook.fileClaim(report, details);
    this.showReceipt(form, receipt);
  }

  onNotice(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const report = this.readForm(form, INCIDENT_FIELDS);
    const details = this.readForm(form, ["fullName", "phone", "yourInsurer", "yourReference"]);
    const problem = Insurer.incidentProblem(report);
    const errors = problem ? { incident: problem } : ClaimBook.noticeErrors(details);
    if (this.showErrors(form, errors)) return;
    const receipt = ClaimBook.fileNotice(report, details);
    this.showReceipt(form, receipt);
  }

  showErrors(form, errors) {
    let first = null;
    for (const line of form.querySelectorAll(".field-error")) {
      const name = line.dataset.for;
      const text = errors[name] || "";
      line.textContent = text;
      line.hidden = !text;
      const input = form.elements[name];
      if (input) input.setAttribute("aria-invalid", text ? "true" : "false");
      if (text && !first) first = input || line;
    }
    if (first) first.focus?.();
    return Boolean(first);
  }

  showReceipt(form, receipt) {
    const box = this.el("div", "", "receipt");
    box.setAttribute("role", "status");
    box.append(this.el("h3", `Received: ${receipt.reference}`));
    const steps = this.el("ul", "");
    for (const step of receipt.next_steps) steps.append(this.el("li", step));
    box.append(steps, this.el("p", "Demo only: no real claim was made.", "muted"));
    form.replaceWith(box);
    this.renderClaims();
  }

  renderClaims() {
    const box = this.doc.querySelector("#claims-list");
    if (!box) return;
    const claims = ClaimBook.list();
    box.replaceChildren();
    if (!claims.length) {
      box.append(this.el("p", "No claims or notices made in this browser yet.", "muted"));
      return;
    }
    const list = this.el("ul", "");
    for (const c of claims) {
      list.append(this.el("li", `${c.reference}: ${c.kind === "claim" ? "claim" : "notice from another driver"} for an accident on ${c.date}, received ${c.filedAt.slice(0, 10)}.`));
    }
    box.append(list);
  }

  el(tag, text, className = "") {
    const node = this.doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}

/** The page object. site-actions.js and site.js import this same module. */
export const App = { page: null };

if (typeof document !== "undefined" && document.querySelector("#quote-form")) {
  App.page = new InsurerPage(document);
  App.page.mount();
}
