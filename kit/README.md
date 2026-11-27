# Open Cover starter kit

Build a complete Open Cover insurer website from one data file. Halvane Mutual, Merrow & Vale Assurance and Pebbl are all built from this kit; only their data differs.

The site you get has:

- a home page with a quote form, a claim form and a third-party notice form;
- a policy wording page, with every clause linkable by number;
- an assistant (the agentic web runtime) that answers from the same rules as the forms;
- an action bridge that gives other agentic sites the three Open Cover reads, and the two filings in your own window;
- an `agent-manifest.json`, network file and `links.json` that pass the agentic web's checks.

There is no server. Claims in the demo are kept in the visitor's browser; a real insurer would send them to its own system from `bridge/filing-window.js` and `js/insurer.js` (`ClaimBook`).

## Add an insurer

1. Copy a data file: `cp kit/data/pebbl.js kit/data/my-insurer.js`, and set `id` to `"my-insurer"`.
2. Edit it (the fields are below).
3. Check it: `node open-cover/check.mjs data kit/data/my-insurer.js`.
4. Add `"my-insurer"` to `SITES` in `tools/origins.mjs`, with its address under `local` and `prod`.
5. Build: `node tools/build.mjs local`. The site is in `dist/local/my-insurer/`.
6. Serve and look: `node vendor/agentify-website/scripts/serve_site.mjs dist/local/my-insurer --port 8084`.
7. Once it is live, check it from another site: `node open-cover/check.mjs site https://…/my_insurer_network`, then the [tester](https://cover-desk.pages.dev/open-cover/tester.html).

Cover Desk picks up every insurer in `SITES`, so it compares yours with the others on the next build.

## The data file

| Field | What it is |
| --- | --- |
| `id`, `name`, `short` | The build's id, the full name and a short name for tight spaces. |
| `prefix` | Two capital letters. Policy numbers are `PREFIX-123456`, claims `PREFIX-CLM-…`, notices `PREFIX-TPN-…`. |
| `network` | The agent network's name, in `snake_case`. Its address is the site's base plus this name. |
| `product`, `tagline`, `about` | Shown on the home page and in `get_insurer_facts`. |
| `colors` | `primary`, `accent`, `ink`, `paper`, `soft`. Check contrast: text in `ink` on `paper` and white on `primary` should both reach 4.5:1. |
| `brand` (optional) | Overrides the type and shape: `head` (heading font stack), `radius`, `logoRadius`, `primaryDark`, `accentInk`, `line`, `fieldLine`, `muted`, `tracking`, `nav` (`normal` or `small-caps`). |
| `claimsContact`, `claimReportDays` | How to reach claims, and how many days after an accident a claim is accepted. |
| `demoPolicy` | A policy number visitors can use in the demo. |
| `rating` | How the premium is worked out (below). |
| `excess` | The excess schedule. Each has an `amount` and a `clause`; `young` has `under` (an age), `inexperienced` has `underYears`. `windscreen` and `theft` are not counted in the accident total. |
| `benefits` | `{ name, included, detail, clause }`. Name a courtesy car benefit `Courtesy car`: Cover Desk's comparison has a column for it. |
| `exclusions` | `{ summary, clause, when }`. `when` says whose quote flags it: `business`, `unnamed_sometimes`, `saltmarsh`, `street`, or `always` (listed for everyone, flagged for no one). |
| `wording` | The policy wording: `{ id, title, text }` for each clause. Every `clause` above must be one of these ids. |

### Rating

```
yearly premium = (base + perThousand × car value / 1000 + perKm × km a month × 12)
                 × age factor × years licensed factor × area × parking × other drivers × use
```

`kind` is `annual` or `per_km` (only the wording of the price basis changes). `age` and `licensed` are bands: the first band whose `max` is at least the value gives the factor. A use or other-drivers factor of `null` means you do not cover it: a quote for business use gets an Open Cover refusal citing your `business` exclusion, and unnamed drivers are quoted with a warning that they would not be covered.

## Rules the kit keeps for you

- Requests carry no identity. The forms in the filing window are the only place a visitor types a name, phone or policy number, and those go to your site only. The assistant gets the reference.
- Every action's input schema is the profile's, and extra fields are refused.
- Filings are shared only with the sites in `CALLERS` (Cover Desk, by default; the build writes `bridge/callers.js`). Reads are shared with every site.
- The same facts get the same `quote_id` and price.
