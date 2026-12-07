// node tests/course.test.js — checks the course data without a browser.
const fs = require("fs"), path = require("path"), vm = require("vm");
const ctx = { self: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/course.js"), "utf8"), ctx);
const { WORDS, TRACKS } = ctx.self.COURSE;
const fails = [];
const W = {};
for (const [h, p, e] of WORDS) {
  if (W[h]) fails.push(`word listed twice: ${h}`);
  W[h] = { p, e };
  if (!/^[一-鿿]+$/.test(h)) fails.push(`not hanzi: ${h}`);
  if (/[:;—]/.test(e)) fails.push(`punctuation in English: ${h} ${e}`);
}
const MARKS = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ";
for (const [h, p] of WORDS) {
  const marks = [...p].filter((c) => MARKS.includes(c)).length, syl = h.length;
  // each syllable carries one mark, except neutral-tone syllables (xièxie, bàba, le)
  if (marks > syl) fails.push(`more tone marks than syllables: ${h} ${p}`);
  if (syl === 1 && h !== "了" && marks !== 1) fails.push(`one-syllable word without a tone mark: ${h} ${p}`);
}
for (const [k, tr] of Object.entries(TRACKS)) {
  const known = new Set(), ids = new Set();
  for (const u of tr.units) {
    if (ids.has(u.id)) fails.push(`unit id twice: ${u.id}`);
    ids.add(u.id);
    for (const l of u.lessons) {
      for (const h of l.w) { if (!W[h]) fails.push(`${k}/${u.id} "${l.t}": unknown word ${h}`); known.add(h); }
      for (const s of l.s) {
        for (const h of s.zh) if (!known.has(h)) fails.push(`${k}/${u.id} "${l.t}": sentence "${s.en}" uses ${h} before it is taught`);
        if (!W[s.extra]) fails.push(`${k}/${u.id}: extra tile ${s.extra} is not a word`);
        if (s.zh.includes(s.extra)) fails.push(`${k}/${u.id}: extra tile ${s.extra} is part of the answer`);
        if (/[:;—]/.test(s.en)) fails.push(`punctuation in sentence: ${s.en}`);
      }
      if (l.tip && /[—;]/.test(l.tip.body + l.tip.title)) fails.push(`em dash or semicolon in tip: ${l.t}`);
    }
  }
}
// a lesson needs four different English meanings in its pool for the choice questions
const meanings = new Set(WORDS.map(([, , e]) => e));
if (meanings.size !== WORDS.length) fails.push("two words share one English meaning (choices would have two right answers)");
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
console.log(`course OK: ${WORDS.length} words, ${Object.values(TRACKS).reduce((n, t) => n + t.units.reduce((m, u) => m + u.lessons.length, 0), 0)} lessons`);
