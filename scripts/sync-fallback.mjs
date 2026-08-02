#!/usr/bin/env node
/*
 * Regenerates the embedded FALLBACK_BRIEF constant in app.js from
 * data/brief.json, so the two never drift out of sync. Run this any time
 * you edit data/brief.json:
 *
 *   node scripts/sync-fallback.mjs
 *
 * FALLBACK_BRIEF exists so the prototype still works if opened via file://
 * or if the fetch to data/brief.json fails for any reason — it must always
 * be byte-for-byte equivalent (as JSON) to data/brief.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const briefPath = path.join(repoRoot, "data", "brief.json");
const appPath = path.join(repoRoot, "app.js");

const brief = JSON.parse(fs.readFileSync(briefPath, "utf8"));
const appSrc = fs.readFileSync(appPath, "utf8");

const startMarker = "const FALLBACK_BRIEF = ";
const endMarker = "\n\nasync function loadBrief()";

const startIdx = appSrc.indexOf(startMarker);
if (startIdx === -1) {
  throw new Error(`Could not find "${startMarker}" in app.js`);
}
const afterStart = startIdx + startMarker.length;
const endIdx = appSrc.indexOf(endMarker, afterStart);
if (endIdx === -1) {
  throw new Error(`Could not find end marker "${endMarker.trim()}" in app.js after FALLBACK_BRIEF`);
}

const json = JSON.stringify(brief, null, 2);
const newSrc = `${appSrc.slice(0, afterStart)}${json};${appSrc.slice(endIdx)}`;

fs.writeFileSync(appPath, newSrc);
console.log(`FALLBACK_BRIEF synced from data/brief.json (${brief.chapters.length} chapters).`);
