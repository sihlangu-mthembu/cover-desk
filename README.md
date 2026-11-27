# Cover Desk

**Compare car cover by what it covers, and file your claim after an accident, through three insurers' own agentic websites.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). Four static sites on four origins, each with its own agent network (MVP Profile 0.3), talking to each other in the visitor's browser:

| Site | What it does |
| --- | --- |
| [Cover Desk](https://cover-desk.pages.dev) | Asks all three insurers for a quote on your profile, with your consent for each, and saves a comparison with the policy clause behind every number. After an accident, files your claim with your insurer and a third-party notice with the other driver's insurer. |
| [Halvane Mutual](https://halvane-mutual.pages.dev) | Cheapest; higher excesses; named drivers only. |
| [Merrow & Vale Assurance](https://merrow-vale.pages.dev) | Low excess, courtesy car, roadside help. |
| [Pebbl](https://pebbl-insure.pages.dev) | Pay per kilometre; claims online only; no business use. |
| [Open Cover 0.1](https://cover-desk.pages.dev/open-cover/) | The shared profile they speak, with a [live tester](https://cover-desk.pages.dev/open-cover/tester.html). |

All three insurers, the town of Kestrel Bay and every price are fictional.

## What's worth looking at

- **Your identity never reaches an AI.** Quote and incident requests have no field for a name, policy number, plate or phone, and every request rejects fields it does not know. Filing opens the insurer's own window on the insurer's own origin; you type your details there, and the assistant gets back only the reference. An end-to-end test checks the chat and the model log for the details typed.
- **Numbers come from the insurer, not the model.** Each insurer's quote is a site action (`get_car_quote`) that its assistant and its own forms both call. Cover Desk's comparison table is written by a page action (`save_comparison`) from what the insurers returned, with clause references.
- **Consent before every contact.** Cover Desk names its three peers in `allowed_peers`, with a closed peer policy, and the runtime shows a consent card before each insurer is contacted.
- **No key and no cost to try it.** A small Cloudflare Worker (`proxy/`) runs the chat on Workers AI's free daily allocation, with a per-visitor rate limit and a model allow-list; there is no AI provider key anywhere. When the day's allowance is used up, the chat says so. Visitors can add their own key (it goes to their own provider, never to the Worker), or press **Watch a demo run**, which plays the whole flow in the browser with scripted answers and the real insurer sites.
- **A community contribution: [Open Cover](open-cover/).** A profile for car insurance on the agentic web: five actions, nine JSON Schemas with no identity fields, a [browser tester](open-cover/site/tester.js), a [CLI check](open-cover/check.mjs) and a [starter kit](kit/README.md) that builds a complete insurer site from one data file.

## Layout

```
cover-desk/      Cover Desk: page, page actions, demo run, build
kit/             The insurer starter kit: business rules, page, bridge actions, filing window
kit/data/        One data file per insurer
open-cover/      The profile (open-cover.js), CLI check, spec page and tester
proxy/           The model proxy Worker
tools/           Build (node tools/build.mjs local|test|prod) and site addresses
tests/           Unit tests, a scripted model and the end-to-end browser test
vendor/agentify-website/   The agentify-website skill and browser runtime, unchanged (Apache 2.0)
```

## Run it locally

Requires Node 22.

```
node tools/build.mjs local
S=vendor/agentify-website/scripts/serve_site.mjs
node $S dist/local/cover-desk --host localhost --port 8080 &
node $S dist/local/halvane --port 8081 &
node $S dist/local/merrow-vale --port 8082 &
node $S dist/local/pebbl --host localhost --port 8083 &
```

Open http://localhost:8080 and add a key in ⚙ AI model settings (Otari or OpenRouter). The four sites need four origins, hence the mix of `localhost` and `127.0.0.1`.

## Test it

```
node tools/build.mjs test
node --test "tests/*.test.mjs"                       # rules, agent files, proxy
for f in kit/data/*.js; do node open-cover/check.mjs data $f; done
tests/serve-test.sh &                                # four sites and a scripted model
python3 tests/e2e.py /tmp/e2e                        # a real browser through compare and claim
python3 tests/demo_run.py /tmp/demo                  # the demo-run buttons, with no model at all
```

The end-to-end test needs Python Playwright. The scripted model stands in for the LLM, so the test checks the sites, the consent cards, the partner calls and the filing windows without a provider.

## Deploy

`.github/workflows/deploy.yml` runs the tests, deploys the Worker, builds with its address and deploys the four sites to Cloudflare Pages. It needs two repository secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Nothing costs money: the sites are on Cloudflare Pages' free plan, and the Worker uses Workers AI on the Workers Free plan, whose daily allowance is a hard stop.

## Licence

Apache 2.0. The vendored skill and runtime keep their own Apache 2.0 licence and notices.
