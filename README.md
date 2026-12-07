# Learn Mandarin

Beginner Mandarin a few minutes a day, live at https://cn.borisnala.com. Two courses share one engine: Everyday Chinese
(greetings, numbers, people, family, food) and Chinese for Banking and Finance (money, big numbers, the bank, markets,
compliance, crypto). 97 words, 23 lessons, a unit test closing every unit.

Learners start without an account. After the first lesson the app offers to save progress; an account keeps the streak
and words on every device and turns on push reminders.

## Run, test, deploy

```bash
npm install
npx wrangler d1 execute learn-mandarin --local --file schema.sql   # once
printf 'VAPID_JWK=%s\nPUSH_TEST_PREFIX=http://127.0.0.1:8799/\n' "$(node scripts/vapid_key.js)" > .dev.vars
npm run dev                                                        # http://127.0.0.1:8787
npm test                                                           # course, reminder logic, end-to-end smoke
./deploy.sh                                                        # tests, then cn.borisnala.com
```

`.dev.vars` is never committed. `PUSH_TEST_PREFIX` lets a local endpoint receive pushes during development.
Production has `VAPID_JWK` as a Worker secret (`node scripts/vapid_key.js | npx wrangler secret put VAPID_JWK`). A push to `main` deploys through
GitHub Actions once the repository has the `CLOUDFLARE_API_TOKEN` secret.

## How it fits together

| Part | Where | What it does |
|---|---|---|
| App | `public/app.js` | Pages, the lesson engine, unit-test gate, reminder and account screens |
| State and sync | `public/store.js` | One JSON document per learner, kept in the browser and merged with the account's copy |
| Course | `public/course.js` | Every word and both courses. Content changes go here only |
| Tab bar | `public/glass.js` | The liquid glass bar and its lens, ported from the Autoply app |
| API | `src/index.js` | Sign-up and sign-in, progress, push subscriptions, the 15-minute reminder cron |
| Leagues and friends | `src/social.js` | Weekly leagues, friend requests, friend streaks, nudges |
| Reminder rules | `src/remind.js` | Which notification a learner gets now and in which words (the bandit). Pure, tested in `tests/logic.test.mjs` |
| Database | `schema.sql` | D1 tables: users, sessions, progress, push_subs, notifications, login_ip, social, league, league_results, friends, sends |

**Sync never overwrites.** Two devices merge: lessons done and words learned are a union, test scores and daily XP
take the higher value, a word's memory takes the latest review, and the streak comes from the device that practised
last. Settings follow the newer copy.

**Accounts follow the Autoply Worker.** PBKDF2-SHA256 passwords (100,000 rounds), a random session token stored only as
its SHA-256, an HttpOnly SameSite=Strict `__Host-` cookie, 5 wrong passwords lock an account for 15 minutes, 30
failures an hour lock a network. Every write must be JSON, which a form on another site cannot send. A session lasts
400 days, the longest a browser keeps a cookie, and renews on use once a day, so a learner never signs in again unless
they sign out or change the password. Each learner keeps the 10 most recently used sessions.

**Each account is cached on its own.** The browser keeps one copy of progress per account (`lm-state-v3:<name>`) and
a small cache beside it (`lm-cache:<name>`: the account, the server version last synced, whether changes are unsent,
the league and friends). The app opens signed in, and offline, from these. A pull sends `since=<version>` and the
server returns the document only when it changed, in one D1 round trip; a push happens only when something changed.
A second account on the same browser never reads the first one's copy, and signing out deletes the account's copy
there. The service worker revalidates app files with their ETag, so an unchanged file costs a 304.

**Pushes carry no text.** The cron decides, stores the notification, and sends an empty Web Push signed with VAPID. The
service worker then asks `/api/notifications/latest` with the learner's own cookie. Nothing readable passes through the
push services.

**Leagues.** A week runs Monday to Sunday, UTC. A learner's first XP of the week puts them in a group of up to 30 in
their league: Bamboo, Lantern, Silk, Porcelain, Jade, Dragon. At the close the top fifth moves up and, in groups of 5 or
more, the bottom fifth moves down. League XP comes from the learner's own progress, so the server lets it rise by at most
30 XP a minute plus 60.

**Friends.** A request, then an accept. Friends see each other's streak and weekly XP, the days they both practised
(the friend streak) and can nudge once a day. "Show Me in Leagues" off hides a learner from leagues and friend search;
a missing name, a hidden learner and your own name get the same answer, so nobody can probe who has an account.

**Unit tests gate the road.** A unit's lessons open only after the previous unit's test (10 questions, no pinyin, 8 to
pass). Jump Here takes a later unit's test and, on a pass, stamps everything before it.

## Why it works: what the research says, and what this app takes from it

Duolingo publishes much of what moved its numbers. The useful lessons are mechanics that any learning app can use.
This app copies none of its name, mascot, art or wording.

1. **A streak that one lesson keeps.** Duolingo found the streak is its strongest habit lever, and that separating the
   streak from the daily goal (a streak needs one lesson, the goal is extra) raised day-14 retention by 3.3% and daily
   learners by 1% ([improving the streak](https://blog.duolingo.com/improving-the-streak)). Here the streak counts any
   finished lesson, test or review, and the XP goal is shown separately.
2. **Slack in the streak.** Letting learners hold two streak freezes raised daily learners by 0.38% without more days
   off ([streak habit research](https://blog.duolingo.com/how-duolingo-streak-builds-habit)). Here a freeze is earned
   by finishing the three daily quests, up to two, and used without a tap on a missed day.
3. **Spaced review from a memory model.** Half-life regression gives each word a half-life h in days, and predicts
   recall as 2^(-days since last seen / h) ([Settles and Meeder, ACL 2016](https://aclanthology.org/P16-1174/)). Here
   h starts at 1 day, doubles on a right answer (2.6 times when the word was nearly forgotten) and drops to 45% on a
   miss. A word is due under 50% recall. The strength bars show that recall.
4. **One guided path.** The 2022 move from a tree to a single path aimed to guide learners and mix review in, and
   Duolingo reported better reading and listening scores on it
   ([new home screen](https://blog.duolingo.com/new-duolingo-home-screen-design)). The complaint was lost freedom, so
   this app keeps Jump Here: pass a unit's test and every lesson up to it is stamped.
5. **Retention before acquisition.** Duolingo's growth model found that the retention of current users moved daily
   actives most, and that a 10-day streak sharply lowers drop-off
   ([Lenny's Newsletter, Jorge Mazal](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)). The
   first build spends its effort on coming back tomorrow: quests, freezes, milestones, due words on the Review tab badge.
6. **Reminders that know what you did.** A notification at the learner's chosen time only on days without practice,
   a streak warning at 21:00, a nudge while a unit test holds the next unit shut, and a few nudges after days away
   (days 2, 3, 5, 7, 14, 30, then silence). Each kind at most once a day, none between 22:30 and 08:00.
7. **Leagues and friends.** Weekly leagues matched with similar learners
   ([Duolingo leagues](https://blog.duolingo.com/duolingo-leagues-leaderboards/)). Learners with at least one friend
   streak are 22% more likely to finish their daily lesson
   ([friend streak](https://blog.duolingo.com/product-lessons-friend-streak/)), so friends here get one, plus a nudge.
8. **Reminder words chosen by a bandit.** Duolingo's Recovering Difference Softmax raised daily actives by 0.5% and
   new-learner retention by 2% ([Yancey and Settles, KDD 2020](https://research.duolingo.com/papers/yancey.kdd20.pdf)).
   `src/remind.js` follows the paper: a template scores by how much more often learners practise within 2 hours after
   it than after the others, a template the learner saw recently is penalised (γ 0.017, half-life 15 days), and a
   softmax at τ 0.01 picks. Until a template has 30 sends it scores neutral, so every template keeps being tried.
9. **Reminders at the learner's own hour.** By default the reminder comes half an hour before the median time the
   learner started practising over their last 7 practice days, never before 08:00 or after 21:00.
10. **Rewards that feed back into practice.** All three daily quests earn a streak freeze; with 2 freezes in hand they
   earn 15 minutes of double XP instead. Five achievement tracks with levels: streak, words, unit tests, perfect
   lessons, total XP.
11. **Speaking and listening slowly.** One "Say it" exercise per lesson where the browser has speech recognition; it
   never costs a life and "Can't Speak Now" skips it for 15 minutes. Every voice button, the answer sheet and the
   word list have a Slow button: a word at half speed, a sentence one word at a time with a pause between. Words are
   never cut into syllables, which would lose tone changes such as 你好 (nǐ hǎo said as ní hǎo).
12. **Feedback on every answer.** A sound, a vibration, the right answer shown at once, a running "in a row" count.

## Why a banking and finance track

The owner works in fintech and compliance, and most beginner courses stop at food and family. A finance learner needs
different words early, and some things that trip up English speakers in numbers and markets:

- **Big numbers group by four zeros.** 万 wàn is 10,000 and 亿 yì is 100,000,000, so 1,000,000 is 一百万. Reading
  figures fast in 万 and 亿 is the first skill a finance learner needs, and unit 2 teaches it.
- **两 versus 二.** 两千 is 2,000 and 两块 is 2 yuan, where English speakers say 二.
- **元 written, 块 spoken.** Prices are printed in 元 and said in 块.
- **Red means up.** Chinese market screens show rises in red and falls in green.
- **Know your customer.** The 身份证 national ID card, 审核 review and 合规 compliance are daily words in onboarding.
- **买 mǎi and 卖 mài** (buy and sell) differ only by tone, the clearest case for the tone drills.

Track content: Money, Big numbers, At the bank, Markets, Work and compliance, Crypto. 57 words, 12 lessons, each with
sentences to build and a tip where a rule matters.

## Why a banking and finance track


The owner works in fintech and compliance, and most beginner courses stop at food and family. A finance learner needs
different words early, and some things that trip up English speakers in numbers and markets:

- **Big numbers group by four zeros.** 万 wàn is 10,000 and 亿 yì is 100,000,000, so 1,000,000 is 一百万. Reading
  figures fast in 万 and 亿 is the first skill a finance learner needs, and unit 2 teaches it.
- **两 versus 二.** 两千 is 2,000 and 两块 is 2 yuan, where English speakers say 二.
- **元 written, 块 spoken.** Prices are printed in 元 and said in 块.
- **Red means up.** Chinese market screens show rises in red and falls in green.
- **Know your customer.** The 身份证 national ID card, 审核 review and 合规 compliance are daily words in onboarding.
- **买 mǎi and 卖 mài** (buy and sell) differ only by tone, the clearest case for the tone drills.

Track content: Money, Big numbers, At the bank, Markets, Work and compliance, Crypto. 57 words, 12 lessons, each with
sentences to build and a tip where a rule matters.

## Security

Static files carry a Content Security Policy (scripts from this site only, no framing), HSTS, nosniff and a
Permissions-Policy that allows only the microphone (`public/_headers`). A password typed while signed in (change,
delete) counts toward the same 5-try lockout as signing in. A learner holds 10 push devices at most, 5 test pushes an
hour, 20 friend requests a day, 100 friends. Deleting an account deletes every row about it, including nudges it sent.

## Next

- All 150 HSK 1 words in Everyday, and a Finance unit on payments (支付宝, 微信支付, 二维码).
- Speaking: repeat-after-me with speech recognition where the browser has it, scored on tones.
- Stroke order and handwriting.
- Intermediate and Advanced: HSK 2 to 4, and real finance headlines.
