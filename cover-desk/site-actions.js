// Registers Cover Desk's page operations with the agent runtime.
// Only the names in agent-manifest.json "actions.agentTools" become website_<name> tools.
import { App } from "./js/desk.js";
import { INSURERS } from "./js/insurers.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_driver_profile",
      description: "Read the driver profile the visitor filled in on this page: the rating facts insurers need, what is still missing, their priorities, and the three insurers. Call it first whenever the visitor asks to compare cover or for a quote, and again in each turn that needs it: they can change the page. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getProfile(),
    });
    actions.register({
      name: "get_incident_notes",
      description: "Read the accident notes the visitor filled in on this page: date, time, area, what happened, vehicles, injuries, police reference yes or no, whether the car can be driven, who caused it, their own insurer and the other driver's insurer, and what is still missing. Call it first whenever the visitor asks for help after an accident. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getIncident(),
    });
    actions.register({
      name: "save_comparison",
      description: "Call it only after you have asked the insurers and shown the visitor the comparison, to keep it on the page. One row per insurer that answered, with figures exactly as the insurers gave them. Returns ok and when it was saved.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["rows", "recommendation"],
        properties: {
          rows: {
            type: "array",
            minItems: 1,
            maxItems: 3,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["insurer", "monthly", "annual", "total_excess", "courtesy_car", "key_points", "clauses"],
              properties: {
                insurer: { type: "string", enum: INSURERS.map((i) => i.name), description: "The insurer's name." },
                monthly: { type: "number", minimum: 0, maximum: 100000, description: "Monthly premium in dollars, as the insurer gave it." },
                annual: { type: "number", minimum: 0, maximum: 1000000, description: "Yearly premium in dollars, as the insurer gave it." },
                total_excess: { type: "number", minimum: 0, maximum: 100000, description: "The excess this driver would pay on an accident claim." },
                courtesy_car: { type: "boolean", description: "Whether a courtesy car is included." },
                key_points: { type: "string", minLength: 1, maxLength: 200, description: "What matters most for this driver, such as an exclusion that applies." },
                clauses: { type: "string", minLength: 1, maxLength: 60, description: "The clause numbers behind the row, such as \"3.1, 3.2, 4.1\"." },
              },
            },
          },
          recommendation: { type: "string", minLength: 20, maxLength: 700, description: "Which fits the visitor's priorities and why, citing clauses." },
          unanswered: { type: "string", minLength: 1, maxLength: 300, description: "Anything you could not find out, such as an insurer the visitor declined to contact." },
        },
      },
      execute: (args) => App.page.saveComparison(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
