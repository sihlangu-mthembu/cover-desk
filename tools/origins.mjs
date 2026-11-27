// Where each site lives. "local" serves all four on this machine with distinct origins;
// "prod" is the Cloudflare Pages address of each site.
export const SITES = ["cover-desk", "halvane", "merrow-vale", "pebbl"];

export const ORIGINS = {
  local: {
    "cover-desk": "http://localhost:8080",
    halvane: "http://127.0.0.1:8081",
    "merrow-vale": "http://127.0.0.1:8082",
    pebbl: "http://localhost:8083",
  },
  prod: {
    "cover-desk": "https://cover-desk.pages.dev",
    halvane: "https://halvane-mutual.pages.dev",
    "merrow-vale": "https://merrow-vale.pages.dev",
    pebbl: "https://pebbl-insure.pages.dev",
  },
};

// The end-to-end test uses the local addresses with a scripted model.
ORIGINS.test = ORIGINS.local;

/**
 * The site-funded model proxy (proxy/worker.js), or null for bring-your-own-key only.
 * The deploy workflow sets COVER_DESK_PROXY to the Worker's address after deploying it.
 */
export const PROXY = {
  local: process.env.COVER_DESK_PROXY || null,
  test: "http://127.0.0.1:9099/v1",
  prod: process.env.COVER_DESK_PROXY || null,
};
