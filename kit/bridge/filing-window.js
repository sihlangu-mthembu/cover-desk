// The two filings this insurer shares with Cover Desk: a claim by its own customer, and a
// notice from someone hit by a driver it insures.
//
// A partner's filing runs in a window on this site that the person sees, not in the
// partner's page. The window shows the incident as the assistant described it, and a form
// for the person's own details, with this site's stylesheet. The calling assistant gets
// back only a reference and the next steps, never what the person typed.
import { Insurer, ClaimBook } from "../js/insurer.js";
import { ACTIONS, INCIDENT_REPORT } from "../js/open-cover.js";
import INSURER from "../js/insurer-data.js";
import { CALLERS } from "./callers.js";

const KINDS = {
  claim: {
    action: ACTIONS.claim,
    heading: `Make a claim on your ${INSURER.short} policy`,
    confirm: "Send my claim",
    fields: [
      { name: "policyNumber", label: `Your ${INSURER.short} policy number (demo: ${INSURER.demoPolicy})`, type: "text", autocomplete: "off", maxLength: 12 },
      { name: "fullName", label: "Your full name", type: "text", autocomplete: "name", maxLength: 80 },
      { name: "phone", label: "A phone number we can call", type: "tel", autocomplete: "tel", maxLength: 20 },
      { name: "policeReference", label: "Police case reference, if you have one", type: "text", autocomplete: "off", maxLength: 30, optional: true },
    ],
    errors: (details, report) => ClaimBook.claimErrors(details, report),
    file: (report, details) => ClaimBook.fileClaim(report, details),
  },
  notice: {
    action: ACTIONS.notice,
    heading: `Tell ${INSURER.short} about an accident with one of its drivers`,
    confirm: `Send the notice to ${INSURER.short}`,
    fields: [
      { name: "fullName", label: "Your full name", type: "text", autocomplete: "name", maxLength: 80 },
      { name: "phone", label: "A phone number we can call", type: "tel", autocomplete: "tel", maxLength: 20 },
      { name: "yourInsurer", label: "Your own insurer", type: "text", autocomplete: "off", maxLength: 80 },
      { name: "yourReference", label: "Your insurer's claim reference, if you have one", type: "text", autocomplete: "off", maxLength: 30, optional: true },
      { name: "otherDriver", label: `The ${INSURER.short} driver's name or plate, if you know it`, type: "text", autocomplete: "off", maxLength: 80, optional: true },
    ],
    errors: (details) => ClaimBook.noticeErrors(details),
    file: (report, details) => ClaimBook.fileNotice(report, details),
  },
};

export class FilingWindow {
  static claimDefinition() {
    return {
      name: ACTIONS.claim,
      description: `File a car claim with ${INSURER.name} for its own customer, in one call, with the incident facts from the request. A window opens on ${INSURER.short}'s site, where the person checks the incident and types their policy number, name and phone, so never ask for those. It returns once they confirm or cancel there: the claim reference and next steps, or ok false with the reason, such as an accident reported too late or the person cancelling.`,
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: CALLERS,
      confirmsInWindow: true,
      inputSchema: INCIDENT_REPORT,
      execute: (args, context) => FilingWindow.start("claim", args, context),
    };
  }

  static noticeDefinition() {
    return {
      name: ACTIONS.notice,
      description: `Tell ${INSURER.name} about an accident in which one of its drivers hit the person, in one call, with the incident facts from the request. A window opens on ${INSURER.short}'s site, where the person checks it and types their name, phone and own insurer, so never ask for those. It returns once they confirm or cancel there: the notice reference and next steps, or ok false with the reason.`,
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: CALLERS,
      confirmsInWindow: true,
      inputSchema: INCIDENT_REPORT,
      execute: (args, context) => FilingWindow.start("notice", args, context),
    };
  }

  static start(kind, report, context) {
    const problem = Insurer.incidentProblem(report);
    if (problem) {
      return { ok: false, reason: problem };
    }
    const state = { kind: KINDS[kind], report, caller: FilingWindow.hostOf(context?.callerOrigin), done: false };
    return new Promise((resolve) => FilingWindow.show(state, resolve));
  }

  static show(state, resolve) {
    state.resolve = resolve;
    document.title = `${state.kind.heading} | ${INSURER.name}`;
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    const header = FilingWindow.el("header", "", "site-header");
    header.append(FilingWindow.el("span", INSURER.name, "brand"));
    const main = FilingWindow.el("main", "", "filing-window");
    const intro = FilingWindow.el("section", "", "intro");
    intro.append(
      FilingWindow.el("h1", state.kind.heading),
      FilingWindow.el("p", `The assistant on ${state.caller} asked ${INSURER.short} to do this for you. Check the accident below, then type your details here, not in the chat. The chat only gets the reference and the next steps.`),
      FilingWindow.el("p", `Demo: ${INSURER.name} is fictional, and no real claim is made.`, "demo-banner"),
    );
    const card = FilingWindow.el("section", "", "panel");
    card.setAttribute("aria-label", "The accident, as the assistant described it");
    card.append(FilingWindow.el("h2", "The accident"));
    for (const line of Insurer.incidentLines(state.report)) {
      card.append(FilingWindow.el("p", line));
    }
    card.append(FilingWindow.el("p", "If any of this is wrong, choose Cancel and correct it in the chat.", "muted"));
    main.append(intro, card, FilingWindow.form(state, main));
    document.body.append(header, main);
    state.form.elements[state.kind.fields[0].name].focus();
  }

  static form(state, main) {
    const form = FilingWindow.el("form", "", "panel");
    form.noValidate = true;
    state.form = form;
    state.messages = {};
    const fieldset = document.createElement("fieldset");
    fieldset.append(FilingWindow.el("legend", "Your details"));
    for (const field of state.kind.fields) {
      const id = `filing-${field.name}`;
      const wrap = FilingWindow.el("div", "", "field");
      const label = FilingWindow.el("label", field.label);
      label.htmlFor = id;
      const input = document.createElement("input");
      Object.assign(input, { id, name: field.name, type: field.type, autocomplete: field.autocomplete, maxLength: field.maxLength, required: !field.optional });
      const message = FilingWindow.el("p", "", "field-error");
      message.id = `${id}-error`;
      message.hidden = true;
      input.setAttribute("aria-describedby", message.id);
      state.messages[field.name] = message;
      wrap.append(label, input, message);
      fieldset.append(wrap);
    }
    const confirm = FilingWindow.el("button", state.kind.confirm);
    confirm.type = "submit";
    const cancel = FilingWindow.el("button", "Cancel", "secondary");
    cancel.type = "button";
    const row = FilingWindow.el("div", "", "actions");
    row.append(confirm, cancel);
    form.append(fieldset, row);
    form.addEventListener("submit", (event) => FilingWindow.submit(state, main, event));
    cancel.addEventListener("click", () => FilingWindow.cancel(state, main));
    return form;
  }

  static submit(state, main, event) {
    event.preventDefault();
    if (state.done) return;
    const details = {};
    for (const field of state.kind.fields) {
      details[field.name] = state.form.elements[field.name].value;
    }
    const errors = state.kind.errors(details, state.report);
    let first = null;
    for (const [name, line] of Object.entries(state.messages)) {
      const text = errors[name] || "";
      line.textContent = text;
      line.hidden = !text;
      state.form.elements[name].setAttribute("aria-invalid", text ? "true" : "false");
      if (text && !first) first = state.form.elements[name];
    }
    if (first) {
      first.focus();
      return;
    }
    const receipt = state.kind.file(state.report, details);
    state.done = true;
    const box = FilingWindow.el("section", "", "receipt");
    box.append(FilingWindow.el("h2", `Received: ${receipt.reference}`));
    const steps = FilingWindow.el("ul", "");
    for (const step of receipt.next_steps) steps.append(FilingWindow.el("li", step));
    box.append(steps, FilingWindow.el("p", `This window closes now. The chat on ${state.caller} shows the reference too.`));
    main.replaceChildren(box);
    state.resolve(receipt);
  }

  static cancel(state, main) {
    if (state.done) return;
    state.done = true;
    const box = FilingWindow.el("section", "", "panel");
    box.append(FilingWindow.el("h2", "Cancelled"), FilingWindow.el("p", `Nothing was sent. This window closes now, and the chat on ${state.caller} carries on.`));
    main.replaceChildren(box);
    state.resolve({ ok: false, reason: `The person cancelled in ${INSURER.short}'s window. Nothing was filed.` });
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static el(tag, text, className = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}
