/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, run without a build */
/**
 * Read-only diagnostic: lists the capture-time metadata of one entry's media, to explain the
 * gallery/slideshow order (src/utils/media-capture-time.ts).
 *
 * Run from the app directory as the app user, e.g.:
 *   TITEL="Schicksalsberg" node scripts/diagnose-media-times.js
 * TITEL picks the most recently updated entry with at least 4 media whose title contains it.
 */
const fs = require("fs"), path = require("path");
const db = require("better-sqlite3")("prisma/dev.db", { readonly: true });
const exifr = require("exifr");
const root = process.env.MEDIA_UPLOAD_DIR || "public/uploads";
const title = process.env.TITEL || "";
const entry = db.prepare(`SELECT e.id, e.title, COUNT(m.id) AS n FROM Entry e JOIN EntryMedia m ON m.entryId = e.id
  WHERE e.title LIKE ? GROUP BY e.id HAVING n >= 4 ORDER BY e.updatedAt DESC LIMIT 1`).get(`%${title}%`);
if (!entry) { console.log("Kein Eintrag mit mindestens 4 Medien gefunden."); process.exit(0); }
console.log(`Eintrag: "${entry.title}" (${entry.n} Medien)\n`);
const media = db.prepare("SELECT url FROM EntryMedia WHERE entryId = ?").all(entry.id);
const videoInfo = (file) => {
  const buf = fs.readFileSync(file); let pos = 0;
  while (pos + 8 <= buf.length) {
    let size = buf.readUInt32BE(pos); const type = buf.toString("latin1", pos + 4, pos + 8); let hs = 8;
    if (size === 1) { size = Number(buf.readBigUInt64BE(pos + 8)); hs = 16; } else if (size === 0) size = buf.length - pos;
    if (size < hs) break;
    if (type === "moov") {
      const moov = buf.subarray(pos + hs, pos + size); const i = moov.indexOf("mvhd");
      const v = moov[i + 4]; const s = v === 1 ? Number(moov.readBigUInt64BE(i + 8)) : moov.readUInt32BE(i + 8);
      const apple = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:?\d{2}/.exec(moov.toString("latin1"));
      return { mvhdUtc: s ? new Date((s - 2082844800) * 1000).toISOString() : "-", apple: apple ? apple[0] : "-" };
    }
    pos += size;
  }
  return { mvhdUtc: "?", apple: "?" };
};
(async () => {
  for (const { url } of media) {
    const file = path.join(root, url.replace(/^\/uploads\//, ""));
    const name = path.basename(url).slice(0, 28);
    if (!fs.existsSync(file)) { console.log(name, "DATEI FEHLT"); continue; }
    if (/\.(mp4|mov|webm|m4v)$/i.test(url)) {
      const v = videoInfo(file); console.log(name.padEnd(30), "VIDEO  mvhd(UTC):", v.mvhdUtc, " Apple:", v.apple);
      continue;
    }
    let t = null;
    try { t = await exifr.parse(file, { pick: ["DateTimeOriginal", "OffsetTimeOriginal", "OffsetTime", "CreateDate", "Make", "Model"], reviveValues: false }); } catch {}
    t = t || {};
    console.log(name.padEnd(30), String(t.Make || "-").padEnd(8), String(t.Model || "-").padEnd(18),
      "Aufnahme:", t.DateTimeOriginal || t.CreateDate || "KEINE", " Zone:", t.OffsetTimeOriginal || t.OffsetTime || "-");
  }
})();
