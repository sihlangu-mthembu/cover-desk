// Registers the insurer page's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// The business rules live in js/insurer.js; this module only wraps the page's methods.
import { App } from "./js/app.js";
import INSURER from "./js/insurer-data.js";
import { ACTIONS, FACTS_REQUEST, WORDING_REQUEST, QUOTE_REQUEST, INCIDENT_REPORT } from "./js/open-cover.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.factsAction());
    actions.register(SiteActions.wordingAction());
    actions.register(SiteActions.quoteAction());
    actions.register(SiteActions.prefillClaimAction());
  }

  static factsAction() {
    return {
      name: ACTIONS.facts,
      description: `Read who ${INSURER.name} is, its car cover in brief, how to claim and links to its pages. Call it when the visitor asks about the insurer, how to contact it or how to claim, and for a link to give. Changes nothing.`,
      effect: "read",
      inputSchema: FACTS_REQUEST,
      execute: () => App.page.getFacts(),
    };
  }

  static wordingAction() {
    return {
      name: ACTIONS.wording,
      description: `Find the clauses of ${INSURER.name}'s policy wording that answer a question about an excess, a benefit, an exclusion, claims or cancelling. Call it before saying what is or is not covered, and give the clause numbers from its result. Changes nothing.`,
      effect: "read",
      inputSchema: WORDING_REQUEST,
      execute: (args) => App.page.searchWording(args.query),
    };
  }

  static quoteAction() {
    return {
      name: ACTIONS.quote,
      description: `Price ${INSURER.product} from the published rates. Needs all the driver's facts; ask the visitor for any you do not have and never guess one. Returns the premium, every excess with whether it applies to this driver, benefits and exclusions with clause numbers, or ok false with the reason. Changes nothing and sells nothing.`,
      effect: "read",
      inputSchema: QUOTE_REQUEST,
      execute: (args) => App.page.getQuote(args),
    };
  }

  static prefillClaimAction() {
    return {
      name: "prefill_claim_form",
      description: `Call it only when the visitor asks to start a claim on their ${INSURER.short} policy, with the facts they told you. Fills in the incident part of the claim form on this page and moves them to it; the visitor types their policy number, name and phone there and sends it themselves, so never ask for those in the chat. Returns what was filled, or ok false with the reason, such as an accident reported too late.`,
      effect: "write",
      inputSchema: INCIDENT_REPORT,
      execute: (args) => App.page.prefillClaimForm(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
