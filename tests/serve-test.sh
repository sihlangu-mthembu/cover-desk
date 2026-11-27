#!/bin/bash
# Serve the four test sites and the scripted model, for tests/e2e.py.
# Build first: node tools/build.mjs test
cd "$(dirname "$0")/.."
S=vendor/agentify-website/scripts/serve_site.mjs
node $S dist/test/cover-desk --host localhost --port 8080 &
node $S dist/test/halvane --port 8081 &
node $S dist/test/merrow-vale --port 8082 &
node $S dist/test/pebbl --host localhost --port 8083 &
node tests/mock-llm.mjs 9099 &
wait
