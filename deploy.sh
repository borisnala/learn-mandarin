#!/usr/bin/env bash
# Tests against a local wrangler dev, then deploy to cn.borisnala.com. Needs `npx wrangler login` or CLOUDFLARE_API_TOKEN.
set -euo pipefail
cd "$(dirname "$0")"
node tests/course.test.js
node tests/logic.test.mjs
if ! curl -sf -o /dev/null http://127.0.0.1:8787/; then
  [ -f .dev.vars ] || printf 'VAPID_JWK=%s\nPUSH_TEST_PREFIX=http://127.0.0.1:8799/\n' "$(node scripts/vapid_key.js)" > .dev.vars
  npx wrangler d1 execute learn-mandarin --local --file schema.sql > /dev/null
  npx wrangler dev --local --port 8787 > .wrangler-dev.log 2>&1 & DEV=$!
  trap 'kill $DEV' EXIT
  for i in $(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done
fi
node tests/smoke.js http://127.0.0.1:8787/
npx wrangler deploy
