#!/usr/bin/env node
// Checks the data files and deploy inputs. No dependencies. Run from anywhere: node scripts/check.mjs
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const ACRE_KM2 = 0.0040468564224;
const OUTLINE_TOLERANCE = 0.15;

// Parks whose NPS boundary file and NPS acreage report disagree by more than the tolerance.
// The outline is the NPS boundary in each case. Check again when either source changes.
const OUTLINE_ALLOW = {
  acadia: "outline about 0.71 of the label",
  "american-samoa": "outline about 1.35 of the label",
  "indiana-dunes": "outline about 1.21 of the label",
  "wrangell-st-elias": "outline about 1.26 of the label, park polygon only",
};

// Monuments and recreation areas allowed past the tolerance. None are NPS units, so there is no NPS
// boundary to redraw them from: the PAD-US outline and PAD-US acreage disagree. NPS units are drawn from
// the NPS boundary by scripts/nps_unit.py, so they pass.
const LAND_OUTLINE_ALLOW = {
  "national-monument-ca-mojave-trails-national-monument": "BLM, 1.25",
  "national-monument-ut-bears-ears-national-monument": "BLM, 1.30",
  "national-monument-ca-berryessa-snow-mountain-national-monument": "BLM and Forest Service, 0.51",
  "national-monument-ca-sand-to-snow-national-monument": "BLM and Forest Service, 0.78",
  "national-monument-ut-jurassic-national-monument": "BLM, 0.79",
  "national-monument-ca-saint-francis-dam-national-monument": "Forest Service, 0.70",
  "national-monument-mt-pompeys-pillar-national-monument": "BLM, 3.01",
  "national-monument-us-aleutian-islands-world-war-ii-national-monument-kiska-area-": "Fish and Wildlife Service, 0.53",
  "national-monument-ak-aleutian-islands-world-war-ii-national-monument-atka-area-1": "Fish and Wildlife Service, 0.24",
};

const failures = [];
function check(name, problems) {
  const list = problems.filter(Boolean);
  if (list.length) {
    failures.push(name);
    console.log(`FAIL ${name}`);
    list.slice(0, 20).forEach((p) => console.log(`     ${p}`));
    if (list.length > 20) console.log(`     ...and ${list.length - 20} more`);
  } else {
    console.log(`pass ${name}`);
  }
}

// 1. Every JSON file parses.
const jsonFiles = readdirSync(root).filter((f) => f.endsWith(".json") || f === "site.webmanifest");
const data = {};
check(
  `JSON parses (${jsonFiles.length} files)`,
  jsonFiles.map((f) => {
    try {
      data[f] = JSON.parse(read(f));
      return null;
    } catch (err) {
      return `${f}: ${err.message}`;
    }
  }),
);
if (!data["parks.json"] || !data["shapes.json"] || !data["lands.json"] || !data["land-shapes.json"]) {
  console.log("\nStopping: the data files must parse before the other checks can run.");
  process.exit(1);
}

const parks = data["parks.json"];
const parkShapes = data["shapes.json"].parks;
const lands = data["lands.json"];
const landShapes = data["land-shapes.json"].lands;

// 2. parks.json and shapes.json describe the same parks.
const parkNames = parks.map((p) => p.name);
const shapeNames = parkShapes.map((s) => s.name);
check("parks.json and shapes.json names match", [
  parks.length !== parkShapes.length && `${parks.length} parks, ${parkShapes.length} shapes`,
  ...parkNames.filter((n) => !shapeNames.includes(n)).map((n) => `no shape for ${n}`),
  ...shapeNames.filter((n) => !parkNames.includes(n)).map((n) => `no park for shape ${n}`),
]);

// 3. lands.json and land-shapes.json are joined by position, so they must line up.
check("lands.json and land-shapes.json line up", [
  lands.length !== landShapes.length && `${lands.length} lands, ${landShapes.length} shapes`,
  ...lands.map((m, i) => landShapes[i] && landShapes[i].slug !== m.slug && `index ${i}: ${m.slug} has shape ${landShapes[i].slug}`),
]);

// 4. Ids are unique. The app uses the slug, or the name when there is no slug.
const ids = [...parks, ...lands].map((p) => p.slug || p.name);
const seen = new Set();
check(
  `ids are unique (${ids.length})`,
  ids.map((id) => (seen.has(id) ? `duplicate id ${id}` : (seen.add(id), null))),
);

// 5. Ranks within a kind run 1..n in descending acreage, and shapes carry the same rank.
const kinds = new Map([["national_park", parks.map((p) => ({ meta: p, shape: parkShapes.find((s) => s.name === p.name) }))]]);
lands.forEach((m, i) => {
  if (!kinds.has(m.kind)) kinds.set(m.kind, []);
  kinds.get(m.kind).push({ meta: m, shape: landShapes[i] });
});
const rankProblems = [];
for (const [kind, rows] of kinds) {
  const sorted = rows.slice().sort((a, b) => a.meta.rank - b.meta.rank);
  sorted.forEach(({ meta, shape }, i) => {
    if (meta.rank !== i + 1) rankProblems.push(`${kind}: ${meta.name} has rank ${meta.rank}, expected ${i + 1}`);
    if (i && meta.acres > sorted[i - 1].meta.acres) rankProblems.push(`${kind}: ${meta.name} (${meta.acres} ac) ranks below ${sorted[i - 1].meta.name} (${sorted[i - 1].meta.acres} ac)`);
    if (shape && shape.rank !== meta.rank) rankProblems.push(`${kind}: ${meta.name} shape rank ${shape.rank}, record rank ${meta.rank}`);
  });
}
check(`ranks follow acreage (${[...kinds].map(([k, r]) => `${k} ${r.length}`).join(", ")})`, rankProblems);

// 6. Park descriptions end on a complete sentence.
check(
  "park descriptions end in terminal punctuation",
  parks.map((p) => !/[.!?]["”’)]?$/.test((p.description || "").trim()) && `${p.slug}: ...${(p.description || "").slice(-40)}`),
);

// 7. Each park's drawn outline matches its labeled area.
function outlineKm2(shape) {
  let units = 0;
  for (const chunk of shape.d.split("M")) {
    const n = (chunk.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    let twice = 0;
    for (let i = 0; i + 1 < n.length; i += 2) {
      const j = (i + 2) % n.length;
      twice += n[i] * n[j + 1] - n[j] * n[i + 1];
    }
    units += Math.abs(twice) / 2;
  }
  const q = shape.q || 40;
  return (units * q * q) / 1e6;
}
const outlineProblems = [];
const allowed = [];
for (const p of parks) {
  const shape = parkShapes.find((s) => s.name === p.name);
  if (!shape) continue;
  const label = p.km2 || p.acres * ACRE_KM2;
  const ratio = outlineKm2(shape) / label;
  if (Math.abs(ratio - 1) <= OUTLINE_TOLERANCE) continue;
  if (OUTLINE_ALLOW[p.slug]) allowed.push(`${p.slug} ${ratio.toFixed(2)}`);
  else outlineProblems.push(`${p.slug}: outline is ${ratio.toFixed(2)} times the labeled ${label} km²`);
}
for (const slug of Object.keys(OUTLINE_ALLOW)) {
  if (!parks.some((p) => p.slug === slug)) outlineProblems.push(`allowlist names a missing park: ${slug}`);
}
check(`park outlines within ${OUTLINE_TOLERANCE * 100}% of label (allowed: ${allowed.join(", ") || "none"})`, outlineProblems);

// 8. Each monument and recreation area outline matches its labeled acreage.
const landOutlineProblems = [];
const landAllowed = [];
lands.forEach((m, i) => {
  if (m.kind !== "national_monument" && m.kind !== "national_recreation") return;
  const label = m.acres * ACRE_KM2;
  const ratio = landShapes[i] ? outlineKm2(landShapes[i]) / label : 0;
  if (Math.abs(ratio - 1) <= OUTLINE_TOLERANCE) return;
  if (LAND_OUTLINE_ALLOW[m.slug]) landAllowed.push(m.slug);
  else landOutlineProblems.push(`${m.slug}: outline is ${ratio.toFixed(2)} times the labeled ${m.acres} acres`);
});
for (const slug of Object.keys(LAND_OUTLINE_ALLOW)) {
  if (!lands.some((m) => m.slug === slug)) landOutlineProblems.push(`allowlist names a missing row: ${slug}`);
}
check(`monument and recreation outlines within ${OUTLINE_TOLERANCE * 100}% of label (${landAllowed.length} allowed)`, landOutlineProblems);

// 9. Inline scripts hash to a value the Content-Security-Policy allows.
const headers = read("_headers");
const allowedHashes = new Set([...headers.matchAll(/'(sha256-[A-Za-z0-9+/=]+)'/g)].map((m) => m[1]));
const hashProblems = [];
for (const page of ["index.html", "404.html"]) {
  if (!existsSync(join(root, page))) {
    if (page === "index.html") hashProblems.push("index.html is missing");
    continue;
  }
  for (const [, body] of read(page).matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    const hash = `sha256-${createHash("sha256").update(body, "utf8").digest("base64")}`;
    if (!allowedHashes.has(hash)) hashProblems.push(`${page}: inline script ${hash} is not in _headers`);
  }
}
check("inline scripts match the CSP hash in _headers", hashProblems);

// 10. Every file the stage script copies exists.
const stage = read("scripts/stage.sh");
const staged = stage
  .split("\n")
  .filter((line) => /^\s*cp\s/.test(line))
  .flatMap((line) => line.trim().split(/\s+/).slice(1))
  .filter((token) => !token.startsWith("-") && !token.startsWith('"$'));
check(
  `scripts/stage.sh lists only existing files (${staged.length})`,
  staged.map((f) => !existsSync(join(root, f)) && `missing: ${f}`),
);

console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll checks passed.");
process.exit(failures.length ? 1 : 0);
