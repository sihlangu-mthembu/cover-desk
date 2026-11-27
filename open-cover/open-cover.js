// Open Cover profile 0.1: shared shapes for car insurance on the open agentic web.
//
// Every insurer that follows the profile offers the same actions with these inputs and
// returns these outputs, so a comparison or claims site can work with any of them without
// custom code. The schemas use only the JSON Schema keywords that the agentic web
// browser runtime validates (type, properties, required, additionalProperties: false,
// items, enum, minimum, maximum, minLength, maxLength, minItems, maxItems, format date),
// so an insurer can use them unchanged as action input schemas.
//
// Privacy rule: a request never carries who the driver is. Names, ID numbers, policy
// numbers, plates, phone numbers and emails are not fields of any request shape, and every
// object rejects extra fields. People type those details only in the insurer's own window.

export const PROFILE = "open-cover/0.1";

export const AREAS = ["old_town", "harbourside", "hillcrest", "saltmarsh"];
export const PARKING = ["garage", "driveway", "street"];
export const EXTRA_DRIVERS = ["none", "named", "unnamed_sometimes"];
export const CAR_USE = ["private", "commuting", "business"];
export const FAULT_VIEW = ["other_driver", "me", "shared", "unsure"];

/** The actions an insurer offers, by name. Reads are shared with every site. */
export const ACTIONS = {
  facts: "get_insurer_facts",
  wording: "search_policy_wording",
  quote: "get_car_quote",
  claim: "start_car_claim",
  notice: "notify_third_party_incident",
};

/** Input of get_insurer_facts: nothing. */
export const FACTS_REQUEST = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

/** Input of search_policy_wording. */
export const WORDING_REQUEST = {
  type: "object",
  additionalProperties: false,
  required: ["query"],
  properties: {
    query: {
      type: "string",
      minLength: 2,
      maxLength: 120,
      description: "What to look for in the policy wording, in plain words, such as \"young driver excess\" or \"courtesy car\".",
    },
  },
};

/** Input of get_car_quote: rating facts only. */
export const QUOTE_REQUEST = {
  type: "object",
  additionalProperties: false,
  required: ["driver_age", "years_licensed", "area", "car_value", "parking", "km_per_month", "extra_drivers", "car_use"],
  properties: {
    driver_age: {
      type: "integer",
      minimum: 17,
      maximum: 90,
      description: "The main driver's age in years.",
    },
    years_licensed: {
      type: "integer",
      minimum: 0,
      maximum: 73,
      description: "Full years the main driver has held a licence.",
    },
    area: {
      type: "string",
      enum: AREAS,
      description: "Where the car is kept overnight in Kestrel Bay.",
    },
    car_value: {
      type: "integer",
      minimum: 2000,
      maximum: 150000,
      description: "The car's market value in dollars.",
    },
    parking: {
      type: "string",
      enum: PARKING,
      description: "Where the car is parked overnight.",
    },
    km_per_month: {
      type: "integer",
      minimum: 0,
      maximum: 10000,
      description: "Kilometres driven in a typical month.",
    },
    extra_drivers: {
      type: "string",
      enum: EXTRA_DRIVERS,
      description: "Whether anyone else drives the car: nobody, drivers named on the policy, or occasionally someone not named.",
    },
    car_use: {
      type: "string",
      enum: CAR_USE,
      description: "Private use only, private use plus commuting, or business use such as deliveries or ride-hailing.",
    },
  },
};

/** Input of start_car_claim and notify_third_party_incident: what happened, no identities. */
export const INCIDENT_REPORT = {
  type: "object",
  additionalProperties: false,
  required: ["incident_date", "incident_time", "area", "description", "vehicles_involved", "injuries", "police_reference_obtained", "drivable", "fault_view"],
  properties: {
    incident_date: {
      type: "string",
      format: "date",
      description: "The date of the accident, YYYY-MM-DD.",
    },
    incident_time: {
      type: "string",
      minLength: 5,
      maxLength: 5,
      description: "The time of the accident, 24-hour HH:MM.",
    },
    area: {
      type: "string",
      enum: [...AREAS, "elsewhere"],
      description: "Where it happened, roughly.",
    },
    description: {
      type: "string",
      minLength: 10,
      maxLength: 500,
      description: "What happened, in a few sentences. No names, plates, phone numbers or policy numbers.",
    },
    vehicles_involved: {
      type: "integer",
      minimum: 1,
      maximum: 6,
      description: "How many vehicles were involved, including the visitor's.",
    },
    injuries: {
      type: "boolean",
      description: "Whether anyone was hurt.",
    },
    police_reference_obtained: {
      type: "boolean",
      description: "Whether the police gave a case reference. The number itself is typed in the insurer's window.",
    },
    drivable: {
      type: "boolean",
      description: "Whether the visitor's car can still be driven safely.",
    },
    fault_view: {
      type: "string",
      enum: FAULT_VIEW,
      description: "Who the visitor thinks caused it.",
    },
  },
};

/**
 * The shapes an insurer returns. These describe outputs, so the tester checks them in
 * full; they are not passed to the runtime as input schemas.
 */
const CLAUSE = {
  type: "object",
  additionalProperties: false,
  required: ["id", "title", "text", "url"],
  properties: {
    id: { type: "string", minLength: 1, maxLength: 12 },
    title: { type: "string", minLength: 1, maxLength: 120 },
    text: { type: "string", minLength: 1, maxLength: 1200 },
    url: { type: "string", minLength: 8, maxLength: 300 },
  },
};

export const FACTS_RESULT = {
  type: "object",
  additionalProperties: false,
  required: ["profile", "insurer", "product", "summary", "claims_contact", "links", "demo_notice"],
  properties: {
    profile: { type: "string", enum: [PROFILE] },
    insurer: { type: "string", minLength: 1, maxLength: 80 },
    product: { type: "string", minLength: 1, maxLength: 80 },
    summary: { type: "string", minLength: 1, maxLength: 600 },
    claims_contact: { type: "string", minLength: 1, maxLength: 200 },
    links: {
      type: "object",
      additionalProperties: false,
      required: ["home", "wording", "quote", "claim"],
      properties: {
        home: { type: "string", minLength: 8, maxLength: 300 },
        wording: { type: "string", minLength: 8, maxLength: 300 },
        quote: { type: "string", minLength: 8, maxLength: 300 },
        claim: { type: "string", minLength: 8, maxLength: 300 },
      },
    },
    demo_notice: { type: "string", minLength: 1, maxLength: 300 },
  },
};

export const WORDING_RESULT = {
  type: "object",
  additionalProperties: false,
  required: ["profile", "insurer", "query", "clauses"],
  properties: {
    profile: { type: "string", enum: [PROFILE] },
    insurer: { type: "string", minLength: 1, maxLength: 80 },
    query: { type: "string", minLength: 0, maxLength: 120 },
    clauses: { type: "array", minItems: 0, maxItems: 8, items: CLAUSE },
  },
};

const MONEY = { type: "number", minimum: 0, maximum: 1000000 };

export const QUOTE_OFFER = {
  type: "object",
  additionalProperties: false,
  required: ["profile", "ok", "insurer", "product", "quote_id", "currency", "premium", "excesses", "total_excess_this_driver", "benefits", "exclusions", "valid_until", "assumptions"],
  properties: {
    profile: { type: "string", enum: [PROFILE] },
    ok: { type: "boolean", enum: [true] },
    insurer: { type: "string", minLength: 1, maxLength: 80 },
    product: { type: "string", minLength: 1, maxLength: 80 },
    quote_id: { type: "string", minLength: 4, maxLength: 24 },
    currency: { type: "string", minLength: 3, maxLength: 3 },
    premium: {
      type: "object",
      additionalProperties: false,
      required: ["monthly", "annual", "basis"],
      properties: {
        monthly: MONEY,
        annual: MONEY,
        basis: { type: "string", minLength: 1, maxLength: 300 },
      },
    },
    excesses: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["situation", "amount", "applies_to_this_driver", "clause"],
        properties: {
          situation: { type: "string", minLength: 1, maxLength: 160 },
          amount: MONEY,
          applies_to_this_driver: { type: "boolean" },
          clause: { type: "string", minLength: 1, maxLength: 12 },
        },
      },
    },
    total_excess_this_driver: MONEY,
    benefits: {
      type: "array",
      minItems: 0,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "included", "detail", "clause"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          included: { type: "boolean" },
          detail: { type: "string", minLength: 1, maxLength: 200 },
          clause: { type: "string", minLength: 1, maxLength: 12 },
        },
      },
    },
    exclusions: {
      type: "array",
      minItems: 0,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "relevant_to_this_driver", "clause"],
        properties: {
          summary: { type: "string", minLength: 1, maxLength: 200 },
          relevant_to_this_driver: { type: "boolean" },
          clause: { type: "string", minLength: 1, maxLength: 12 },
        },
      },
    },
    valid_until: { type: "string", format: "date" },
    assumptions: { type: "array", minItems: 0, maxItems: 8, items: { type: "string", minLength: 1, maxLength: 200 } },
  },
};

/** A refusal: the insurer cannot quote or file this, and says why. */
export const REFUSAL = {
  type: "object",
  additionalProperties: false,
  required: ["ok", "reason"],
  properties: {
    profile: { type: "string", enum: [PROFILE] },
    ok: { type: "boolean", enum: [false] },
    reason: { type: "string", minLength: 1, maxLength: 400 },
    field: { type: "string", minLength: 1, maxLength: 40 },
  },
};

export const CLAIM_RECEIPT = {
  type: "object",
  additionalProperties: false,
  required: ["profile", "ok", "kind", "reference", "status", "next_steps", "claims_contact", "note"],
  properties: {
    profile: { type: "string", enum: [PROFILE] },
    ok: { type: "boolean", enum: [true] },
    kind: { type: "string", enum: ["claim", "third_party_notice"] },
    reference: { type: "string", minLength: 4, maxLength: 24 },
    status: { type: "string", enum: ["received"] },
    next_steps: { type: "array", minItems: 1, maxItems: 6, items: { type: "string", minLength: 1, maxLength: 200 } },
    claims_contact: { type: "string", minLength: 1, maxLength: 200 },
    note: { type: "string", minLength: 1, maxLength: 300 },
  },
};

/** All schemas, by file name, for publishing as JSON. */
export const SCHEMAS = {
  "facts-request": FACTS_REQUEST,
  "facts-result": FACTS_RESULT,
  "wording-request": WORDING_REQUEST,
  "wording-result": WORDING_RESULT,
  "quote-request": QUOTE_REQUEST,
  "quote-offer": QUOTE_OFFER,
  "incident-report": INCIDENT_REPORT,
  "claim-receipt": CLAIM_RECEIPT,
  "refusal": REFUSAL,
};

/**
 * Check a value against one of these schemas, with the same keywords the runtime knows.
 *
 * :param schema: The schema.
 * :param value: The value.
 * :param path: Where the value sits, for messages.
 * :return: A list of problems, empty when the value conforms.
 */
export function check(schema, value, path = "$") {
  const problems = [];
  const fail = (why) => problems.push(`${path}: ${why}`);
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      fail("should be an object");
      return problems;
    }
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) fail(`missing "${key}"`);
    }
    for (const [key, item] of Object.entries(value)) {
      const sub = schema.properties?.[key];
      if (!sub) {
        if (schema.additionalProperties === false) fail(`unexpected field "${key}"`);
        continue;
      }
      problems.push(...check(sub, item, `${path}.${key}`));
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) {
      fail("should be a list");
      return problems;
    }
    if (value.length < (schema.minItems ?? 0)) fail(`needs at least ${schema.minItems} items`);
    if (value.length > (schema.maxItems ?? 1000)) fail(`has more than ${schema.maxItems} items`);
    value.forEach((item, i) => problems.push(...check(schema.items, item, `${path}[${i}]`)));
  } else if (schema.type === "integer" || schema.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) fail("should be a number");
    else if (schema.type === "integer" && !Number.isInteger(value)) fail("should be a whole number");
    else if (value < (schema.minimum ?? -Infinity)) fail(`below ${schema.minimum}`);
    else if (value > (schema.maximum ?? Infinity)) fail(`above ${schema.maximum}`);
  } else if (schema.type === "string") {
    if (typeof value !== "string") fail("should be text");
    else {
      if (value.length < (schema.minLength ?? 0)) fail(`shorter than ${schema.minLength}`);
      if (value.length > (schema.maxLength ?? 65536)) fail(`longer than ${schema.maxLength}`);
      if (schema.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("should be a date, YYYY-MM-DD");
    }
  } else if (schema.type === "boolean") {
    if (typeof value !== "boolean") fail("should be true or false");
  }
  if (schema.enum && !schema.enum.some((v) => JSON.stringify(v) === JSON.stringify(value))) {
    fail(`should be one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}`);
  }
  return problems;
}
