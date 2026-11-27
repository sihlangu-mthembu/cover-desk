// An insurer's business rules: quotes, policy wording and claims.
//
// The page, its site actions, the action bridge and the claim windows all call this one
// module, so the assistant and the page's own forms always give the same answers. It
// reads no page and keeps no page state; claims are kept in this browser's storage for
// this site only (a real insurer would send them to its own server).
import INSURER from "./insurer-data.js";
import { PROFILE, QUOTE_REQUEST, INCIDENT_REPORT, check } from "./open-cover.js";

const DAY = 24 * 60 * 60 * 1000;

/** Words a visitor might use for the same thing as the wording does. */
const SYNONYMS = {
  deductible: "excess",
  deductibles: "excess",
  hire: "courtesy",
  rental: "courtesy",
  replacement: "courtesy",
  loan: "courtesy",
  glass: "windscreen",
  windshield: "windscreen",
  breakdown: "roadside",
  tow: "roadside",
  towing: "roadside",
  stolen: "theft",
  flooding: "flood",
  hail: "storm",
  young: "young",
  age: "young",
  learner: "inexperienced",
  new: "inexperienced",
  other: "named",
  friend: "named",
  unnamed: "named",
  uber: "business",
  delivery: "business",
  deliveries: "business",
  rideshare: "business",
  drunk: "alcohol",
  drink: "alcohol",
  claim: "claim",
  cancel: "cancelling",
  refund: "cancelling",
  total: "write-offs",
  "write-off": "write-offs",
};

const STOP = new Set(["the", "a", "an", "is", "are", "my", "i", "do", "does", "you", "your", "for", "of", "to", "in", "on", "and", "or", "what", "how", "if", "it", "be", "with", "about", "any", "can", "will", "there"]);

/** The pieces of an insurer's offer, worked out from its published data. */
export class Insurer {
  static DATA = INSURER;

  /**
   * The site's address, so links in results point at the real pages.
   *
   * :param base: The site's base URL, ending in "/".
   * :return: The links object.
   */
  static links(base) {
    return {
      home: new URL("./", base).href,
      wording: new URL("./wording.html", base).href,
      quote: new URL("./#quote", base).href,
      claim: new URL("./#claim", base).href,
    };
  }

  /**
   * Who the insurer is and how to reach it.
   *
   * :param base: The site's base URL.
   * :return: The facts, in the Open Cover shape.
   */
  static facts(base) {
    const d = INSURER;
    return {
      profile: PROFILE,
      insurer: d.name,
      product: d.product,
      summary: `${d.tagline} ${d.about}`,
      claims_contact: d.claimsContact,
      links: Insurer.links(base),
      demo_notice: `${d.name} is a fictional insurer in the Cover Desk demo. Nothing here is a real insurance offer.`,
    };
  }

  /**
   * Find the clauses that answer a question, best match first.
   *
   * :param query: The question in plain words.
   * :param base: The site's base URL, for clause links.
   * :return: Up to 4 clauses, in the Open Cover shape.
   */
  static searchWording(query, base) {
    const terms = Insurer.terms(query);
    const scored = [];
    for (const clause of INSURER.wording) {
      const title = Insurer.terms(clause.title);
      const text = Insurer.terms(clause.text);
      let score = 0;
      for (const term of terms) {
        if (title.includes(term)) score += 3;
        if (text.includes(term)) score += 1;
      }
      // A short title the question covers well, like "Basic excess", beats a longer one.
      const titleWords = new Set(Insurer.terms(clause.title).filter((_, i) => i % 2 === 0));
      const covered = [...titleWords].filter((w) => terms.includes(w)).length;
      if (titleWords.size) score += (2 * covered) / titleWords.size;
      if (clause.id === query.trim()) score += 10;
      if (score > 0) scored.push({ clause, score });
    }
    scored.sort((a, b) => b.score - a.score || a.clause.id.localeCompare(b.clause.id, undefined, { numeric: true }));
    return {
      profile: PROFILE,
      insurer: INSURER.name,
      query: query.slice(0, 120),
      clauses: scored.slice(0, 6).map(({ clause }) => ({
        id: clause.id,
        title: clause.title,
        text: clause.text,
        url: new URL(`./wording.html#clause-${clause.id}`, base).href,
      })),
    };
  }

  /**
   * Split text into lower-case search terms, with synonyms mapped to the wording's words.
   *
   * :param text: Any text.
   * :return: The terms.
   */
  static terms(text) {
    const words = String(text).toLowerCase().match(/[a-z0-9.\-]+/g) || [];
    const out = [];
    for (const raw of words) {
      const word = raw.replace(/^[.\-]+|[.\-]+$/g, "");
      if (!word || STOP.has(word)) continue;
      out.push(SYNONYMS[word] || word.replace(/s$/, ""));
      out.push(word);
    }
    return out;
  }

  /**
   * Price comprehensive car cover from the published rates.
   *
   * :param request: The rating facts, in the Open Cover quote request shape.
   * :param today: Today's date, for how long the quote is valid.
   * :return: The offer, or {ok: false, reason, field} when the insurer cannot quote.
   */
  static quote(request, today = new Date()) {
    const problems = check(QUOTE_REQUEST, request);
    if (problems.length) {
      return { profile: PROFILE, ok: false, reason: `The quote request is not valid: ${problems.join("; ")}.` };
    }
    if (request.years_licensed > request.driver_age - 16) {
      return { profile: PROFILE, ok: false, reason: "The years licensed cannot be more than the driver's age minus 16.", field: "years_licensed" };
    }
    const d = INSURER;
    const r = d.rating;
    const useFactor = r.use[request.car_use];
    if (useFactor === null) {
      const clause = d.exclusions.find((x) => x.when === "business")?.clause || "5.2";
      return { profile: PROFILE, ok: false, reason: `${d.name} does not cover business use (clause ${clause}), so it cannot quote for it.`, field: "car_use" };
    }
    const age = Insurer.band(r.age, request.driver_age);
    const licensed = Insurer.band(r.licensed, request.years_licensed);
    const area = r.area[request.area];
    const parking = r.parking[request.parking];
    const extra = r.extraDrivers[request.extra_drivers] ?? 1.0;
    const factors = age * licensed * area * parking * extra * useFactor;
    const fixed = r.base + r.perThousand * (request.car_value / 1000);
    const distance = r.perKm * request.km_per_month * 12;
    const annual = Insurer.money((fixed + distance) * factors);
    const monthly = Insurer.money(annual / 12);
    const basis = r.kind === "per_km"
      ? `A monthly base of $${Insurer.money((fixed * factors) / 12).toFixed(2)} plus $${(r.perKm * factors).toFixed(3)} per kilometre. This assumes ${request.km_per_month} km a month; you pay for the kilometres you really drive.`
      : "A yearly premium, paid monthly at no extra charge.";
    const excesses = Insurer.excesses(request);
    const total = excesses.filter((e) => e.applies_to_this_driver && Insurer.isAccidentExcess(e)).reduce((sum, e) => sum + e.amount, 0);
    const assumptions = [
      "The main driver is the policyholder and has no claims or driving convictions in the last 3 years.",
      `Car use: ${request.car_use.replace("_", " ")}. Other drivers: ${request.extra_drivers.replace("_", " ")}.`,
      "The total excess is for an accident claim by the main driver; theft and glass claims have their own excesses.",
      `${d.name} is fictional; this is a demo quote, not an offer.`,
    ];
    if (request.extra_drivers === "unnamed_sometimes" && d.rating.extraDrivers.unnamed_sometimes === null) {
      assumptions.unshift("Only drivers named on the policy are covered. Anyone else who drives the car would not be covered at all (clause 5.1).");
    }
    if (request.car_use === "business") {
      assumptions.unshift("The price includes declaring business use on the policy.");
    }
    return {
      profile: PROFILE,
      ok: true,
      insurer: d.name,
      product: d.product,
      quote_id: `${d.prefix}-Q-${Insurer.hash(JSON.stringify(request))}`,
      currency: "USD",
      premium: { monthly, annual, basis },
      excesses,
      total_excess_this_driver: total,
      benefits: d.benefits.map((b) => ({ ...b })),
      exclusions: d.exclusions.map((x) => ({
        summary: x.summary,
        relevant_to_this_driver: Insurer.relevant(x.when, request),
        clause: x.clause,
      })),
      valid_until: new Date(today.getTime() + 30 * DAY).toISOString().slice(0, 10),
      assumptions: assumptions.slice(0, 8),
    };
  }

  /**
   * The excess schedule for this driver.
   *
   * :param request: The rating facts.
   * :return: Each excess, with whether it applies to this driver.
   */
  static excesses(request) {
    const e = INSURER.excess;
    const list = [
      { situation: "Basic excess on any claim for damage to the car", amount: e.basic.amount, applies_to_this_driver: true, clause: e.basic.clause },
      { situation: `Extra excess when the driver is under ${e.young.under}`, amount: e.young.amount, applies_to_this_driver: request.driver_age < e.young.under, clause: e.young.clause },
      { situation: `Extra excess when the driver has held a licence for less than ${e.inexperienced.underYears} years`, amount: e.inexperienced.amount, applies_to_this_driver: request.years_licensed < e.inexperienced.underYears, clause: e.inexperienced.clause },
      { situation: "Excess for a glass-only claim, instead of the basic excess", amount: e.windscreen.amount, applies_to_this_driver: true, clause: e.windscreen.clause },
      { situation: "Extra excess for a theft claim", amount: e.theft.amount, applies_to_this_driver: true, clause: e.theft.clause },
    ];
    if (e.unnamedDriver) {
      list.push({ situation: "Extra excess when a driver not named on the policy was driving", amount: e.unnamedDriver.amount, applies_to_this_driver: request.extra_drivers === "unnamed_sometimes", clause: e.unnamedDriver.clause });
    }
    return list;
  }

  /**
   * Whether an excess adds to an accident claim by the main driver.
   *
   * :param excess: One excess line.
   * :return: True for the basic, young and inexperienced excesses.
   */
  static isAccidentExcess(excess) {
    const e = INSURER.excess;
    return [e.basic.clause, e.young.clause, e.inexperienced.clause].includes(excess.clause);
  }

  /**
   * Whether an exclusion is one this driver should notice.
   *
   * :param when: The exclusion's condition key.
   * :param request: The rating facts.
   * :return: True when the driver's answers make it matter.
   */
  static relevant(when, request) {
    switch (when) {
      case "unnamed_sometimes": return request.extra_drivers === "unnamed_sometimes";
      case "business": return request.car_use === "business";
      case "saltmarsh": return request.area === "saltmarsh";
      case "street": return request.parking === "street";
      default: return false;
    }
  }

  /**
   * Pick a rating factor from a banded table.
   *
   * :param bands: Bands with an upper limit and a factor, in order.
   * :param value: The value to place.
   * :return: The factor.
   */
  static band(bands, value) {
    return (bands.find((b) => value <= b.max) || bands[bands.length - 1]).f;
  }

  /**
   * Round to cents.
   *
   * :param value: An amount.
   * :return: The amount rounded to 2 decimals.
   */
  static money(value) {
    return Math.round(value * 100) / 100;
  }

  /**
   * A short, stable code for a request, so the same facts always get the same quote id.
   *
   * :param text: The text to hash.
   * :return: Six upper-case hex digits.
   */
  static hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).toUpperCase().padStart(8, "0").slice(0, 6);
  }

  /**
   * Check an incident report before any form is shown.
   *
   * :param report: The incident, in the Open Cover shape.
   * :param today: Today's date.
   * :return: The reason the insurer refuses it, or "" when it can go ahead.
   */
  static incidentProblem(report, today = new Date()) {
    const problems = check(INCIDENT_REPORT, report);
    if (problems.length) {
      return `The incident report is not valid: ${problems.join("; ")}.`;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(report.incident_time)) {
      return "The time must be 24-hour HH:MM, such as 17:45.";
    }
    const when = Date.parse(`${report.incident_date}T00:00:00Z`);
    const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    if (when > now) {
      return "The accident date is in the future.";
    }
    const days = Math.round((now - when) / DAY);
    if (days > INSURER.claimReportDays) {
      return `${INSURER.name} asks for accidents to be reported within ${INSURER.claimReportDays} days (clause 6.1). This one was ${days} days ago, so please contact the claims line: ${INSURER.claimsContact}.`;
    }
    return "";
  }

  /**
   * The lines a person checks before filing, in plain words.
   *
   * :param report: The incident.
   * :return: Summary lines.
   */
  static incidentLines(report) {
    const area = report.area === "elsewhere" ? "outside Kestrel Bay" : `in ${Insurer.areaName(report.area)}`;
    return [
      `When: ${report.incident_date} at ${report.incident_time}, ${area}.`,
      `What happened: ${report.description}`,
      `Vehicles involved: ${report.vehicles_involved}. Anyone hurt: ${report.injuries ? "yes" : "no"}. Police reference: ${report.police_reference_obtained ? "yes" : "no"}. Car drivable: ${report.drivable ? "yes" : "no"}.`,
      `Who caused it, in your view: ${{ other_driver: "the other driver", me: "me", shared: "both of us", unsure: "not sure" }[report.fault_view]}.`,
    ];
  }

  /**
   * A readable name for an area.
   *
   * :param area: The area key.
   * :return: Its name.
   */
  static areaName(area) {
    return { old_town: "Old Town", harbourside: "Harbourside", hillcrest: "Hillcrest", saltmarsh: "Saltmarsh", elsewhere: "elsewhere" }[area] || area;
  }
}

/**
 * The claims and incident notices made on this site, kept in this browser for this site.
 */
export class ClaimBook {
  static KEY = `cover-desk-demo:${INSURER.id}:claims`;

  /**
   * Check the details a person typed in a claim form.
   *
   * :param details: policyNumber, fullName, phone and policeReference.
   * :param report: The incident, for whether a police reference is expected.
   * :return: Errors by field name, empty when all is fine.
   */
  static claimErrors(details, report) {
    const errors = {};
    const policy = String(details.policyNumber || "").trim().toUpperCase();
    if (!new RegExp(`^${INSURER.prefix}-\\d{6}$`).test(policy)) {
      errors.policyNumber = `Enter your ${INSURER.short} policy number, such as ${INSURER.demoPolicy}.`;
    }
    if (String(details.fullName || "").trim().length < 2) {
      errors.fullName = "Enter your full name.";
    }
    if (!/^[+0-9 ()-]{7,20}$/.test(String(details.phone || "").trim())) {
      errors.phone = "Enter a phone number we can call you on.";
    }
    if (report.police_reference_obtained && String(details.policeReference || "").trim().length < 3) {
      errors.policeReference = "Enter the police case reference.";
    }
    return errors;
  }

  /**
   * Check the details a person typed in a third-party notice.
   *
   * :param details: fullName, phone, theirInsurer and theirReference.
   * :return: Errors by field name.
   */
  static noticeErrors(details) {
    const errors = {};
    if (String(details.fullName || "").trim().length < 2) {
      errors.fullName = "Enter your full name.";
    }
    if (!/^[+0-9 ()-]{7,20}$/.test(String(details.phone || "").trim())) {
      errors.phone = "Enter a phone number we can call you on.";
    }
    if (String(details.yourInsurer || "").trim().length < 2) {
      errors.yourInsurer = "Enter the name of your own insurer.";
    }
    return errors;
  }

  /**
   * File a claim and give its receipt.
   *
   * :param report: The incident.
   * :param details: What the person typed; kept on this site only.
   * :return: The receipt, in the Open Cover shape.
   */
  static fileClaim(report, details) {
    const reference = `${INSURER.prefix}-CLM-${ClaimBook.digits()}`;
    ClaimBook.keep({ reference, kind: "claim", report, policy: String(details.policyNumber).trim().toUpperCase(), filedAt: new Date().toISOString() });
    return {
      profile: PROFILE,
      ok: true,
      kind: "claim",
      reference,
      status: "received",
      next_steps: [
        `${INSURER.short} will contact you within 2 working days to arrange an assessment.`,
        report.drivable ? "You can keep driving the car if it is safe to." : "Do not drive the car. Ask for a tow if it is still at the scene.",
        "Keep photos and any receipts for costs you have had.",
      ],
      claims_contact: INSURER.claimsContact,
      note: "Filed in this site's window after the person checked it and typed their own details. Demo only: no real claim was made.",
    };
  }

  /**
   * Record a notice from someone hit by a driver this insurer covers.
   *
   * :param report: The incident.
   * :param details: What the person typed; kept on this site only.
   * :return: The receipt.
   */
  static fileNotice(report, details) {
    const reference = `${INSURER.prefix}-TPN-${ClaimBook.digits()}`;
    ClaimBook.keep({ reference, kind: "third_party_notice", report, filedAt: new Date().toISOString(), yourInsurer: String(details.yourInsurer).trim() });
    const reply = INSURER.wording.find((c) => c.id === "6.2")?.text.match(/within (\d+) working days/)?.[1] || "5";
    return {
      profile: PROFILE,
      ok: true,
      kind: "third_party_notice",
      reference,
      status: "received",
      next_steps: [
        `${INSURER.short} will reply within ${reply} working days, after checking with its own customer.`,
        "Give this reference to your own insurer, so the two insurers can settle between them.",
      ],
      claims_contact: INSURER.claimsContact,
      note: "Recorded in this site's window after the person checked it and typed their own details. Demo only: nothing was sent anywhere.",
    };
  }

  /**
   * The claims and notices made in this browser, newest first, without personal details.
   *
   * :return: A list of {reference, kind, filedAt, date}.
   */
  static list() {
    return ClaimBook.load().map((c) => ({ reference: c.reference, kind: c.kind, filedAt: c.filedAt, date: c.report.incident_date })).reverse();
  }

  static load() {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(ClaimBook.KEY) || "[]");
    } catch {
      return [];
    }
  }

  static keep(entry) {
    try {
      const all = ClaimBook.load();
      all.push(entry);
      globalThis.localStorage?.setItem(ClaimBook.KEY, JSON.stringify(all.slice(-20)));
    } catch {
      // Storage can be off or full; the receipt still stands for this visit.
    }
  }

  static digits() {
    const bytes = new Uint32Array(1);
    globalThis.crypto.getRandomValues(bytes);
    return String(100000 + (bytes[0] % 900000));
  }
}
