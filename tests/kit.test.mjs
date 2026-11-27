// Unit tests for the insurers' business rules and the built sites' agent files.
// Build the test sites first: node tools/build.mjs test. Run: node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { SCHEMAS, check } from "../open-cover/open-cover.js";

const DIST = new URL("../dist/test/", import.meta.url);
const SITES = { halvane: "halvane_mutual", "merrow-vale": "merrow_vale_assurance", pebbl: "pebbl_car" };
const TODAY = new Date("2026-11-27T12:00:00Z");
const DRIVER = { driver_age: 23, years_licensed: 4, area: "old_town", car_value: 14000, parking: "street", km_per_month: 600, extra_drivers: "none", car_use: "commuting" };
const INCIDENT = { incident_date: "2026-11-20", incident_time: "08:15", area: "harbourside", description: "The car behind hit mine at the lights.", vehicles_involved: 2, injuries: false, police_reference_obtained: true, drivable: true, fault_view: "other_driver" };

// ClaimBook keeps claims in the browser's storage; give it a stand-in.
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const built = existsSync(new URL("halvane/js/insurer.js", DIST));
const load = async (site) => import(new URL(`${site}/js/insurer.js`, DIST).href);

test("the published quotes for a 23-year-old commuter", { skip: !built && "build the test sites first" }, async () => {
  const expected = { halvane: [131.69, 1580.32, 1350], "merrow-vale": [146.21, 1754.57, 550], pebbl: [115.58, 1386.94, 800] };
  for (const [site, [monthly, annual, excess]] of Object.entries(expected)) {
    const { Insurer } = await load(site);
    const offer = Insurer.quote(DRIVER, TODAY);
    assert.deepEqual(check(SCHEMAS["quote-offer"], offer), [], site);
    assert.equal(offer.premium.monthly, monthly, `${site} monthly`);
    assert.equal(offer.premium.annual, annual, `${site} annual`);
    assert.equal(offer.total_excess_this_driver, excess, `${site} excess`);
    assert.equal(offer.valid_until, "2026-12-27");
  }
});

test("Pebbl refuses business use with its clause; the others price it", { skip: !built }, async () => {
  const business = { ...DRIVER, car_use: "business" };
  const pebbl = (await load("pebbl")).Insurer.quote(business, TODAY);
  assert.equal(pebbl.ok, false);
  assert.match(pebbl.reason, /clause 5\.2/);
  assert.deepEqual(check(SCHEMAS.refusal, pebbl), []);
  for (const site of ["halvane", "merrow-vale"]) assert.equal((await load(site)).Insurer.quote(business, TODAY).ok, true, site);
});

test("quotes refuse identity fields and impossible facts", { skip: !built }, async () => {
  const { Insurer } = await load("halvane");
  assert.equal(Insurer.quote({ ...DRIVER, full_name: "A Person" }, TODAY).ok, false);
  assert.equal(Insurer.quote({ ...DRIVER, plate: "KB 123" }, TODAY).ok, false);
  const impossible = Insurer.quote({ ...DRIVER, years_licensed: 10 }, TODAY);
  assert.equal(impossible.ok, false);
  assert.equal(impossible.field, "years_licensed");
});

test("Halvane warns that unnamed drivers are not covered", { skip: !built }, async () => {
  const offer = (await load("halvane")).Insurer.quote({ ...DRIVER, extra_drivers: "unnamed_sometimes" }, TODAY);
  assert.equal(offer.ok, true);
  assert.match(offer.assumptions[0], /would not be covered at all/);
});

test("wording search finds the excess clauses", { skip: !built }, async () => {
  for (const site of Object.keys(SITES)) {
    const found = (await load(site)).Insurer.searchWording("how much is the excess", "https://insurer.example/");
    assert.deepEqual(check(SCHEMAS["wording-result"], found), [], site);
    assert.ok(found.clauses.some((c) => c.id === "3.1"), `${site} finds 3.1`);
    assert.ok(found.clauses.every((c) => c.url.startsWith("https://insurer.example/wording.html")), site);
  }
});

test("reporting deadlines follow each insurer's clause 6.1", { skip: !built }, async () => {
  const late = { ...INCIDENT, incident_date: "2026-11-01" }; // 26 days before TODAY
  assert.equal((await load("halvane")).Insurer.incidentProblem(late, TODAY), "");
  assert.match((await load("pebbl")).Insurer.incidentProblem(late, TODAY), /within 14 days/);
  assert.match((await load("halvane")).Insurer.incidentProblem({ ...INCIDENT, incident_date: "2026-12-01" }, TODAY), /future/);
  assert.match((await load("halvane")).Insurer.incidentProblem({ ...INCIDENT, incident_time: "25:00" }, TODAY), /HH:MM/);
});

test("claims check the details typed in the insurer's window", { skip: !built }, async () => {
  const { ClaimBook } = await load("merrow-vale");
  const errors = ClaimBook.claimErrors({ policyNumber: "HM-100234", fullName: "A", phone: "abc" }, INCIDENT);
  assert.deepEqual(Object.keys(errors).sort(), ["fullName", "phone", "policeReference", "policyNumber"]);
  const ok = { policyNumber: "mv-204517", fullName: "Test Person", phone: "+1 555 0100", policeReference: "KB-2211" };
  assert.deepEqual(ClaimBook.claimErrors(ok, INCIDENT), {});
  const receipt = ClaimBook.fileClaim(INCIDENT, ok);
  assert.deepEqual(check(SCHEMAS["claim-receipt"], receipt), []);
  assert.match(receipt.reference, /^MV-CLM-\d{6}$/);
  assert.ok(!JSON.stringify(receipt).includes("Test Person"), "the receipt the assistant sees has no name");
  assert.equal(ClaimBook.list()[0].reference, receipt.reference);
});

for (const [site, network] of Object.entries({ "cover-desk": "cover_desk", ...SITES })) {
  test(`${site}: agent files keep the privacy and partner rules`, { skip: !built }, async () => {
    const manifest = JSON.parse(await readFile(new URL(`${site}/agent-manifest.json`, DIST), "utf8"));
    const net = JSON.parse(await readFile(new URL(`${site}/${network}.network.json`, DIST), "utf8"));
    const front = net.tools.find((t) => t.name === manifest.networks[0].front_man);
    assert.ok(front, "front agent exists");
    assert.ok(front.instructions.length <= 5000, `instructions are ${front.instructions.length} characters`);
    const router = manifest.llm_router;
    assert.notEqual(router.base_url, router.byok_router, "the visitor's key never goes to the site-paid router");
    if (site === "cover-desk") {
      assert.equal(manifest.peer_policy.mode, "closed");
      assert.deepEqual([...manifest.allowed_peers].sort(), ["http://127.0.0.1:8081", "http://127.0.0.1:8082", "http://localhost:8083"]);
    } else {
      const callers = await readFile(new URL(`${site}/bridge/callers.js`, DIST), "utf8");
      const list = JSON.parse(callers.match(/CALLERS = (\[.*\]);/)[1]);
      assert.deepEqual(list, ["http://localhost:8080"], "filings are open to Cover Desk only, never every site");
    }
  });
}
