-- Learn Mandarin. Apply with: npx wrangler d1 execute learn-mandarin --remote --file schema.sql (safe to run again)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
-- The learner's whole progress and settings, one JSON document, newest write wins (the app merges before it writes)
CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_user ON push_subs (user_id);
-- What each push said: the phone fetches the newest one after an empty push wakes it
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  place TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_once ON notifications (user_id, kind, day);
CREATE TABLE IF NOT EXISTS login_ip (
  ip TEXT PRIMARY KEY,
  fails INTEGER NOT NULL,
  since INTEGER NOT NULL
);
-- Leagues and friends. `public` 0 keeps a learner out of leagues and friend search
CREATE TABLE IF NOT EXISTS social (
  user_id INTEGER PRIMARY KEY,
  tier INTEGER NOT NULL DEFAULT 0,
  public INTEGER NOT NULL DEFAULT 1,
  best_tier INTEGER NOT NULL DEFAULT 0
);
-- This week's leagues. week is the Monday (UTC) it starts on; a group holds up to 30 learners of one tier
CREATE TABLE IF NOT EXISTS league (
  week TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  tier INTEGER NOT NULL,
  grp INTEGER NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY (week, user_id)
);
CREATE INDEX IF NOT EXISTS league_group ON league (week, tier, grp);
-- How each finished week ended for a learner; seen once by the app
CREATE TABLE IF NOT EXISTS league_results (
  user_id INTEGER NOT NULL,
  week TEXT NOT NULL,
  tier_from INTEGER NOT NULL,
  tier_to INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  size INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, week)
);
-- a asked b; status 'asked' until b accepts, then 'ok'
CREATE TABLE IF NOT EXISTS friends (
  a INTEGER NOT NULL,
  b INTEGER NOT NULL,
  status TEXT NOT NULL,
  since INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE INDEX IF NOT EXISTS friends_b ON friends (b);
-- Every reminder sent: which template, the odds every eligible template had, and whether the learner practised within 2 hours
CREATE TABLE IF NOT EXISTS sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  tpl TEXT NOT NULL,
  probs TEXT NOT NULL,
  at INTEGER NOT NULL,
  reward INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sends_user ON sends (user_id, at);
