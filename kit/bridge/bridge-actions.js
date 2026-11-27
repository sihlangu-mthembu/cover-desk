// The actions this insurer shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site's network, the bridge loads this module in a hidden frame on this
// site's origin. Only the names in the manifest's "actions.agentTools" reach a partner.
//
// The three reads return only what the public pages show (published rates and wording),
// so every site may use them. The two filings open this site's own window, where the
// person checks them and types their own details; only the sites in CALLERS may ask.
import { Insurer } from "../js/insurer.js";
import { ACTIONS, FACTS_REQUEST, WORDING_REQUEST, QUOTE_REQUEST } from "../js/open-cover.js";
import INSURER from "../js/insurer-data.js";
import { FilingWindow } from "./filing-window.js";

class BridgeActions {
  static EVERY_SITE = ["*"];
  static BASE = new URL("../", import.meta.url).href;

  static registerActions(actions) {
    actions.register({
      name: ACTIONS.facts,
      description: `Read who ${INSURER.name} is, its car cover in brief, how to claim and links to its pages. Changes nothing.`,
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: FACTS_REQUEST,
      execute: () => Insurer.facts(BridgeActions.BASE),
    });
    actions.register({
      name: ACTIONS.wording,
      description: `Find the clauses of ${INSURER.name}'s policy wording that answer a question about an excess, a benefit, an exclusion or claims. Call it before saying what is or is not covered, and give the clause numbers. Changes nothing.`,
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: WORDING_REQUEST,
      execute: (args) => Insurer.searchWording(args.query, BridgeActions.BASE),
    });
    actions.register({
      name: ACTIONS.quote,
      description: `Price ${INSURER.product} from the published rates. Needs all the driver's facts; never guess one. Returns the premium, every excess with whether it applies to this driver, benefits and exclusions with clause numbers, or ok false with the reason. Changes nothing and sells nothing.`,
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: QUOTE_REQUEST,
      execute: (args) => Insurer.quote(args),
    });
    actions.register(FilingWindow.claimDefinition());
    actions.register(FilingWindow.noticeDefinition());
  }
}

export const registerActions = BridgeActions.registerActions;
