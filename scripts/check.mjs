#!/usr/bin/env node
// Checks the data files and deploy inputs. No dependencies. Run from anywhere: node scripts/check.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LABEL_TOLERANCE, forEachPoint, labelKm2, layoutFor, parseRings, planLayout } from "../js/layout.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const ACRE_KM2 = 0.0040468564224;
const OUTLINE_TOLERANCE = 0.15;
// An allowlisted place fails when its ratio moves more than this from the value recorded below,
// so it cannot quietly get worse (or get fixed and leave a stale entry).
const ALLOW_DRIFT = 0.03;

// Parks whose NPS boundary file and NPS acreage report disagree by more than the tolerance.
// The outline is the NPS boundary in each case. Check again when either source changes.
// Each entry is [drawn area / labeled area, why].
const OUTLINE_ALLOW = {
  acadia: [0.71, "NPS boundary file smaller than the acreage report"],
  "indiana-dunes": [1.21, "NPS boundary file larger than the acreage report"],
  "wrangell-st-elias": [1.26, "park polygon only"],
  "american-samoa": [1.35, "NPS boundary file larger than the acreage report; every island unit is drawn"],
};

// Monuments and recreation areas allowed past the tolerance. None are NPS units, so there is no NPS
// boundary to redraw them from: the PAD-US outline and PAD-US acreage disagree. NPS units are drawn from
// the NPS boundary by scripts/nps_unit.py, so they pass.
const LAND_OUTLINE_ALLOW = {
  "national-monument-ca-mojave-trails-national-monument": [1.25, "BLM"],
  "national-monument-ut-bears-ears-national-monument": [1.3, "BLM"],
  "national-monument-ca-berryessa-snow-mountain-national-monument": [0.51, "BLM and Forest Service"],
  "national-monument-ca-sand-to-snow-national-monument": [0.78, "BLM and Forest Service"],
  "national-monument-ut-jurassic-national-monument": [0.79, "BLM"],
  "national-monument-ca-saint-francis-dam-national-monument": [0.7, "Forest Service"],
  "national-monument-mt-pompeys-pillar-national-monument": [3.01, "BLM"],
  "national-monument-us-aleutian-islands-world-war-ii-national-monument-kiska-area-": [0.53, "Fish and Wildlife Service"],
  "national-monument-ak-aleutian-islands-world-war-ii-national-monument-atka-area-1": [0.24, "Fish and Wildlife Service"],
};

// State parks and forests whose pieces sit more than STATE_GAP_KM apart are usually different places PAD-US
// filed under one name; scripts/name_collisions.py splits them. These are one real system in one state.
// Each entry is [largest gap between pieces in km, full span in km, what it is]. Keep in step with
// EXCEPTIONS in scripts/name_collisions.py.
const STATE_GAP_KM = 150;
const STATE_GAP_ALLOW = {
  "state-park-wi-ice-age-trail-nw": [179, 216, "Ice Age Trail segments"],
  "state-park-mt-montana-fish-wildlife-and-parks": [263, 640, "agency holdings"],
  "state-forest-nd-north-dakota-state-forest-service-land": [277, 277, "agency holdings"],
  "state-park-sd-south-dakota-game-fish-and-parks-wildlife-division": [466, 557, "agency holdings"],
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

// Fractional coordinates matter for small islands. Compare the fast reader to native numeric conversion.
check("outline coordinates match the source paths", [...parkShapes, ...landShapes].map(({ d, name }, index) => {
  const expected = d.match(/-?\d+(?:\.\d+)?/g) ?? [];
  let cursor = 0;
  let mismatch = false;
  forEachPoint(d, (x, y) => {
    if (x !== Number(expected[cursor]) || y !== Number(expected[cursor + 1])) mismatch = true;
    cursor += 2;
  });
  return (mismatch || cursor !== expected.length) && (name || `outline ${index}`);
}));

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

check(
  "park descriptions end in terminal punctuation",
  parks.map((p) => !/[.!?]["”’)]?$/.test((p.description || "").trim()) && `${p.slug}: ...${(p.description || "").slice(-40)}`),
);

// 7. Each park's km2 agrees with its acres, allowing for rounding.
check(
  "park km2 matches acres",
  parks.map((p) => {
    const fromAcres = p.acres * ACRE_KM2;
    return typeof p.km2 === "number" && Math.abs(p.km2 - fromAcres) > Math.max(0.2, 0.01 * fromAcres) && `${p.slug}: km2 ${p.km2}, acres give ${fromAcres.toFixed(2)}`;
  }),
);

// 8. Every place has an outline to draw: a path with at least one ring, a positive area and a numeric
// bbox. This runs before any allowlist is consulted, so an allowlisted place with no geometry still fails.
const hasGeometry = (shape) =>
  Boolean(
    shape &&
      typeof shape.d === "string" &&
      parseRings(shape.d).length &&
      Array.isArray(shape.bbox) &&
      shape.bbox.length === 4 &&
      shape.bbox.every(Number.isFinite) &&
      planLayout(shape).drawnKm2 > 0,
  );
check(`every place has an outline (${parkShapes.length + landShapes.length} shapes)`, [
  ...parks.map((p) => !hasGeometry(parkShapes.find((s) => s.name === p.name)) && `${p.slug}: no outline`),
  ...lands.map((m, i) => !hasGeometry(landShapes[i]) && `${m.slug}: no outline`),
]);

// 9 and 10. What the plates draw matches the labeled area. A far-flung place is drawn whole or as its
// largest cluster (js/layout.js, the same code and the same label the plates use), so measure the drawn part.

function outlineCheck(rows, allow, what) {
  const problems = [];
  const allowed = [];
  for (const { slug, shape, label } of rows) {
    if (!hasGeometry(shape)) {
      problems.push(`${slug}: no outline to measure`);
      continue;
    }
    // These rows are federal units, drawn whole unless only a sliver is left out (see planLayout).
    const layout = planLayout(shape, label, { official: true });
    const ratio = layout.drawnKm2 / label;
    const trimmed = layout.scattered ? `, trimmed to ${Math.round(layout.kept * 100)}% of its outline` : "";
    if (allow[slug]) {
      const [recorded] = allow[slug];
      if (Math.abs(ratio - recorded) > ALLOW_DRIFT) problems.push(`${slug}: drawn ${ratio.toFixed(2)} times the label, allowlist records ${recorded}${trimmed}`);
      else allowed.push(`${slug} ${ratio.toFixed(2)}`);
    } else if (Math.abs(ratio - 1) > OUTLINE_TOLERANCE) {
      problems.push(`${slug}: drawn ${ratio.toFixed(2)} times the labeled ${label.toFixed(2)} km²${trimmed}`);
    }
  }
  for (const slug of Object.keys(allow)) {
    if (!rows.some((r) => r.slug === slug)) problems.push(`allowlist names a missing ${what}: ${slug}`);
  }
  return { problems, allowed };
}

const parkResult = outlineCheck(
  parks.map((p) => ({ slug: p.slug, shape: parkShapes.find((s) => s.name === p.name), label: p.km2 || p.acres * ACRE_KM2 })),
  OUTLINE_ALLOW,
  "park",
);
check(`park drawings within ${OUTLINE_TOLERANCE * 100}% of label (allowed: ${parkResult.allowed.join(", ") || "none"})`, parkResult.problems);

const landResult = outlineCheck(
  lands
    .map((m, i) => ({ slug: m.slug, kind: m.kind, shape: landShapes[i], label: m.acres * ACRE_KM2 }))
    .filter((r) => r.kind === "national_monument" || r.kind === "national_recreation"),
  LAND_OUTLINE_ALLOW,
  "row",
);
check(`monument and recreation drawings within ${OUTLINE_TOLERANCE * 100}% of label (${landResult.allowed.length} allowed)`, landResult.problems);

// 11. State park and state forest outlines come from PAD-US and often differ from the listed acreage, so
// there is no blanket area check for them. But when a far-flung one is drawn more than the tolerance off
// its label while the other drawing (whole, or largest cluster) would match, the renderer chose wrong.
const nearLabel = (km2, label) => km2 != null && Math.abs(km2 / label - 1) <= LABEL_TOLERANCE;
check(
  "state parks and forests draw whichever of whole or largest cluster matches the label",
  lands.map((m, i) => {
    if ((m.kind !== "state_park" && m.kind !== "state_forest") || !hasGeometry(landShapes[i])) return null;
    // layoutFor is what js/plate.js calls, so this measures the drawing a visitor sees.
    const label = labelKm2(m);
    const layout = layoutFor(landShapes[i], m);
    if (nearLabel(layout.drawnKm2, label)) return null;
    const better = nearLabel(layout.wholeKm2, label) ? "whole" : nearLabel(layout.clusterKm2, label) ? "largest cluster" : null;
    return better && `${m.slug}: drawn ${(layout.drawnKm2 / label).toFixed(2)} times the label, the ${better} would be ${((better === "whole" ? layout.wholeKm2 : layout.clusterKm2) / label).toFixed(2)}`;
  }),
);

// 12. No state park or state forest has pieces more than STATE_GAP_KM apart: the largest gap in a minimum
// spanning tree over the pieces' bounding boxes, the same measure scripts/name_collisions.py uses.
function largestGapKm(shape) {
  const q = shape.q || 40;
  const boxes = parseRings(shape.d).map((r) => r.bbox);
  const gap = (a, b) => Math.hypot(Math.max(0, Math.max(a[0], b[0]) - Math.min(a[2], b[2])), Math.max(0, Math.max(a[1], b[1]) - Math.min(a[3], b[3]))) * (q / 1000);
  const joined = boxes.map((_, i) => i === 0);
  const best = boxes.map((b) => gap(boxes[0], b));
  let largest = 0;
  for (let n = 1; n < boxes.length; n++) {
    let next = -1;
    for (let i = 0; i < boxes.length; i++) if (!joined[i] && (next < 0 || best[i] < best[next])) next = i;
    joined[next] = true;
    largest = Math.max(largest, best[next]);
    for (let i = 0; i < boxes.length; i++) if (!joined[i]) best[i] = Math.min(best[i], gap(boxes[next], boxes[i]));
  }
  return largest;
}
const gapProblems = [];
lands.forEach((m, i) => {
  if ((m.kind !== "state_park" && m.kind !== "state_forest") || !hasGeometry(landShapes[i])) return;
  const gapKm = largestGapKm(landShapes[i]);
  const allow = STATE_GAP_ALLOW[m.slug];
  if (allow) {
    if (Math.abs(gapKm - allow[0]) > 5) gapProblems.push(`${m.slug}: largest gap ${gapKm.toFixed(0)} km, allowlist records ${allow[0]}`);
  } else if (gapKm > STATE_GAP_KM) {
    gapProblems.push(`${m.slug}: pieces ${gapKm.toFixed(0)} km apart, likely different places under one name (run scripts/name_collisions.py)`);
  }
});
for (const slug of Object.keys(STATE_GAP_ALLOW)) {
  if (!lands.some((m) => m.slug === slug)) gapProblems.push(`allowlist names a missing row: ${slug}`);
}
check(`state parks and forests have no pieces over ${STATE_GAP_KM} km apart (${Object.keys(STATE_GAP_ALLOW).length} allowed)`, gapProblems);

// 13. Every executable inline script hashes to a value the script-src directive allows. A script
// with no type, a JavaScript type, "module" or "importmap" runs under script-src; data blocks such as
// application/ld+json do not. Scripts with a src are external and covered by 'self'.
const hashProblems = [];
const scriptSrc = read("_headers")
  .split("\n")
  .filter((line) => /^\s*Content-Security-Policy\s*:/i.test(line))
  .flatMap((line) => line.slice(line.indexOf(":") + 1).split(";"))
  .map((d) => d.trim())
  .find((d) => /^script-src\s/i.test(d));
if (!scriptSrc) hashProblems.push("_headers has no script-src directive");
const allowedHashes = new Set([...(scriptSrc || "").matchAll(/'(sha256-[A-Za-z0-9+/=]+)'/g)].map((m) => m[1]));
// Attributes by exact name, so data-src or a value containing "src=" is not mistaken for src.
// HTML keeps the first of a repeated attribute, so this does too.
const attributes = (text) => {
  const map = new Map();
  for (const a of text.matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = a[1].toLowerCase();
    if (!map.has(name)) map.set(name, a[2] ?? a[3] ?? a[4] ?? "");
  }
  return map;
};
const executable = (attrs) => {
  const type = attributes(attrs).get("type");
  if (type === undefined) return true;
  const t = type.trim().toLowerCase();
  return t === "" || t === "module" || t === "importmap" || /^(text|application)\/(x-)?(java|ecma|j|live)script/.test(t);
};
if (!existsSync(join(root, "index.html"))) hashProblems.push("index.html is missing");
for (const page of readdirSync(root).filter((f) => f.endsWith(".html"))) {
  // Walk the markup once. A comment is skipped whole, so commented-out scripts never count, and a
  // script is taken whole, so a comment marker inside its text stays part of the body that is hashed.
  const html = read(page);
  const tokens = [...html.matchAll(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const tags = tokens.filter((m) => m[1] !== undefined);
  // If a tag opens that the pattern above can't read, the check would pass it unseen.
  const outside = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  if (/<script\b/i.test(outside)) hashProblems.push(`${page}: a script tag opens that could not be read`);
  for (const [, attrs, body] of tags) {
    if (attributes(attrs).has("src") || !executable(attrs)) continue;
    const hash = `sha256-${createHash("sha256").update(body, "utf8").digest("base64")}`;
    if (!allowedHashes.has(hash)) hashProblems.push(`${page}: inline script${attrs.trim() ? ` (${attrs.trim()})` : ""} ${hash} is not in _headers`);
  }
}
check("inline scripts match the CSP hash in _headers", hashProblems);

// 14. Every file the stage script copies exists.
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

// Run the deploy step in a private temporary directory, without publishing.
if (process.platform !== "win32") {
  const scratch = mkdtempSync(join(tmpdir(), "parks-stage-"));
  try {
    const out = execFileSync("sh", [join(root, "scripts/stage.sh")], {
      env: { ...process.env, TMPDIR: scratch },
      encoding: "utf8",
    }).trim();
    const css = readFileSync(join(out, "style.css"), "utf8");
    const main = join(out, "js/main.js");
    const js = readFileSync(main, "utf8");
    const modules = readdirSync(join(root, "js")).filter((name) => name.endsWith(".js"));
    const bundled = spawnSync("bun", ["--version"]).status === 0;
    check("staged styles, scripts and cached module URLs", [
      !css.includes("fonts/instrument-serif-normal.woff2") && "font path missing",
      !css.includes("@media print") && "print styles missing",
      ...modules.map((file) => !existsSync(join(out, "js", file)) && `missing module: ${file}`),
      bundled && css.length >= read("style.css").length && "CSS did not shrink",
      bundled && /from\s*["']\.\//.test(js) && "main.js still imports other modules",
      bundled && js.length >= modules.reduce((n, file) => n + read(join("js", file)).length, 0) && "JS did not shrink",
      !bundled && (js !== read("js/main.js") || css !== read("style.css")) && "fallback files changed",
      spawnSync(process.execPath, ["--check", main]).status !== 0 && "invalid staged JavaScript",
    ]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// The source repository belongs to the code, and the code identifies the app it builds.
// The app has no ratings or reviews, so it avoids the WebApplication rich-result type.
const schema = JSON.parse(read("index.html").match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const app = schema["@graph"].find((node) => node["@id"] === "https://pw.jonathanrreed.com/#app");
const source = schema["@graph"].find((node) => node["@type"] === "SoftwareSourceCode");
check("the source record points to the web app", [
  (app?.["@type"] !== "CreativeWork" || app.codeRepository) && "expected a CreativeWork without codeRepository",
  (!source?.codeRepository || source.about?.["@id"] !== app?.["@id"]) && "missing source repository or app link",
]);

console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll checks passed.");
process.exit(failures.length ? 1 : 0);
