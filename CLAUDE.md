# Learn Mandarin: instructions for Claude

A beginner Mandarin app at https://cn.borisnala.com. One Cloudflare Worker serves `public/` as static files and the
API in `src/index.js`, with accounts and progress in D1. README.md has the design, the research and the roadmap.

## Code map (graphify)
Build it after a clone and after code edits: `graphify update . --no-cluster` (seconds; `graphify-out/` is not
committed; `.graphifyignore` leaves out course data, images and tests). Before reading code:
- `graphify explain "<function>"`: where it is, who calls it, what it calls.
- `graphify query "<words>" --depth 1` when no name is known.
- `graphify affected "<function>"` before changing a shared function.
Read only the lines these name. app.js is long: read a section, never the file. Put these rules in the prompt of any
subagent that reads code.

## Every change
1. `npm run dev` in one shell (wrangler dev, local D1, `/__scheduled` runs the cron), then `npm test`. All three
   suites must pass: course data, reminder and merge logic, the end-to-end smoke.
2. A schema change: edit `schema.sql`, apply it with `npx wrangler d1 execute learn-mandarin --remote --file schema.sql`
   (statements are `IF NOT EXISTS`; write an `ALTER` for a new column).
3. `./deploy.sh` (tests, then deploy), or push to main with the `CLOUDFLARE_API_TOKEN` repository secret set.
4. Bump `VERSION` in `public/sw.js` when its file list changes.

## Files
- `public/app.js`: pages, lesson engine, league and friends pages, settings. `public/store.js`: state, merge, sync.
  `public/glass.js`: the tab bar physics (Autoply's measured values; change numbers only against a recording).
- `src/index.js`: routes, auth, push, cron. `src/social.js`: leagues and friends. `src/remind.js`: reminder rules,
  templates and the bandit.

## Rules
- Progress is one JSON document. A new field needs a default in `fresh()` and a rule in `merge()` in store.js, so two
  devices never lose it. Test it in `tests/logic.test.mjs`.
- The browser cache is per account (store.js: `stateKey`, `cacheKey`, `S.get`/`S.put`). Data that belongs to an
  account goes there, never in a shared key, and `S.leave(true)` must remove it.
- `summary` (sent with every save) is what the cron sees: the pending test, the next lesson, the week's XP. A reminder
  that needs a new fact gets it there.
- Reminder text lives in `src/remind.js` as templates. Add a template rather than editing a working one: the bandit
  learns which words bring learners back, and a reworded template should start fresh under a new id. Each kind fires
  at most once a day (a unique index), never 22:30 to 08:00 except the streak warning.
- League XP is the learner's own claim; keep the rate caps in `social.js` when XP rules change.
- Secrets: `VAPID_JWK` is a Worker secret. Pipe it from `scripts/vapid_key.js` to `wrangler secret put`; never print it.
- Pinyin carries tone marks, never numbers. A sentence uses only words taught before it. Every English meaning is
  unique. Check every claim about Chinese against a dictionary.
- Liquid Glass only on what floats above the page (owner 2026-12-07; Apple HIG, Materials): the tab bar, the
  header's streak and XP chips (`.top .chip`), the lesson close button `.x`, the toast and the sheet. Every button
  inside a page stays a solid control. Neutral glass, no tint, no gold (a gold pass was rejected and reverted). The
  rules sit in the last block of `public/app.css`. Glass grows to scale 1.1 under the finger.
- Text in the app: plain words, no em dashes, sentence case for body text, Title Case on buttons. Use the
  human-technical-writing style for docs.
- An original app: its own name, look and copy. Common learning-app mechanics only, never another app's name, mascot,
  art, sounds or wording.
