// Outline layout rules, shared by js/plate.js in the browser and scripts/check.mjs in Node.
// Pure functions on a shape record ({ d, bbox }); no DOM.

const SCATTER_RATIO = 10;
const SCATTER_REACH = 5;
// When neither drawing of a far-flung place matches its label, it may be trimmed to its largest
// cluster only when the pieces left out add up to no more than this share of its area. Past that,
// every piece is drawn, however empty the plate.
export const TRIM_LIMIT = 0.1;

// Our outlines use absolute coordinate pairs. Scan them without allocating a list of strings.
// Use the native decimal conversion for small islands with sub-unit coordinates.
export function forEachPoint(path, visit, start = 0, end = path.length) {
  let x;
  let i = start;
  while (i < end) {
    const first = i;
    const negative = path[i] === "-";
    if (negative) i++;
    const digits = i;
    let value = 0;
    while (i < end) {
      const code = path.charCodeAt(i) - 48;
      if (code < 0 || code > 9) break;
      value = value * 10 + code;
      i++;
    }
    if (digits === i) {
      i++;
      continue;
    }
    if (path[i] === ".") {
      i++;
      while (i < end && path[i] >= "0" && path[i] <= "9") i++;
      value = Number(path.slice(first, i));
    } else if (negative) value = -value;
    if (x === undefined) x = value;
    else {
      visit(x, value);
      x = undefined;
    }
  }
}

export function parseRings(d) {
  const rings = [];
  for (let start = d.indexOf("M"); start !== -1;) {
    const next = d.indexOf("M", start + 1);
    const end = next === -1 ? d.length : next;
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    let firstX, firstY, prevX, prevY;
    let twice = 0;
    let count = 0;
    forEachPoint(d, (x, y) => {
      if (count === 0) {
        firstX = x;
        firstY = y;
      } else {
        twice += prevX * y - x * prevY;
      }
      prevX = x;
      prevY = y;
      bbox[0] = Math.min(bbox[0], x);
      bbox[1] = Math.min(bbox[1], y);
      bbox[2] = Math.max(bbox[2], x);
      bbox[3] = Math.max(bbox[3], y);
      count++;
    }, start + 1, end);
    if (count >= 3) {
      twice += prevX * firstY - firstX * prevY;
      rings.push({ d: d.slice(start, end), area: Math.abs(twice) / 2, bbox });
    }
    start = next;
  }
  return rings;
}

export const midpoint = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

// Federal units: the acreage is the agency's figure for the whole unit.
export const isOfficial = (kind) => typeof kind === "string" && !kind.startsWith("state_");

// A drawing "matches" its label when its area is within this share of the labeled area.
export const LABEL_TOLERANCE = 0.15;

const near = (km2, label) => label > 0 && Math.abs(km2 / label - 1) <= LABEL_TOLERANCE;

/**
 * How a shape is drawn. A place made of far-flung pieces (the California coastal rocks, for one) is
 * drawn either whole (`spread`) or as its largest cluster re-centered on the origin (`scattered`).
 * The choice follows what the label counts, given `labelKm2`:
 * (a) if every piece together is within LABEL_TOLERANCE of the label, draw every piece;
 * (b) else if the largest cluster alone is, draw the cluster: the label describes it. This step is
 *     skipped for `official` units (national parks, monuments, recreation areas and forests), whose
 *     acreage counts every piece, so a park never loses an island because one island happens to
 *     match the number;
 * (c) else trim only when the pieces left out are a sliver (TRIM_LIMIT or less of the area), so a
 *     shared-scale view never shows a place much smaller than it is.
 * `wholeKm2`, `clusterKm2` and `drawnKm2` let scripts/check.mjs confirm the better drawing won.
 * `kept` is the share of the outline's area that is drawn.
 */
export function planLayout(shape, labelKm2 = 0, { official = false } = {}) {
  const q = shape.q || 40;
  const toKm2 = (units) => (units * q * q) / 1e6;
  const rings = parseRings(shape.d);
  const total = rings.reduce((sum, r) => sum + r.area, 0);
  const whole = { d: shape.d, box: shape.bbox, dx: 0, dy: 0, scattered: false, spread: false, span: 0, kept: 1, wholeKm2: toKm2(total), clusterKm2: null, drawnKm2: toKm2(total) };
  if (rings.length < 2) return whole;
  const span = Math.max(shape.bbox[2] - shape.bbox[0], shape.bbox[3] - shape.bbox[1]);
  if (!(total > 0) || span <= SCATTER_RATIO * Math.sqrt(total)) return whole;
  rings.sort((a, b) => b.area - a.area);
  const [lx, ly] = midpoint(rings[0].bbox);
  const reach = SCATTER_REACH * Math.sqrt(total);
  const kept = rings.filter((r) => {
    const [x, y] = midpoint(r.bbox);
    return Math.hypot(x - lx, y - ly) <= reach;
  });
  if (kept.length === rings.length) return whole;
  const keptArea = kept.reduce((sum, r) => sum + r.area, 0);
  const spread = { ...whole, spread: true, span, clusterKm2: toKm2(keptArea) };
  const box = kept.reduce(
    (acc, r) => [Math.min(acc[0], r.bbox[0]), Math.min(acc[1], r.bbox[1]), Math.max(acc[2], r.bbox[2]), Math.max(acc[3], r.bbox[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const [cx, cy] = midpoint(box);
  const cluster = { ...spread, d: kept.map((r) => r.d).join(""), box, dx: -cx, dy: -cy, scattered: true, spread: false, kept: keptArea / total, drawnKm2: toKm2(keptArea) };
  if (near(spread.wholeKm2, labelKm2)) return spread;
  if (!official && near(cluster.clusterKm2, labelKm2)) return cluster;
  return total - keptArea > TRIM_LIMIT * total ? spread : cluster;
}

/** The labeled area a drawing is compared with: km2 when the record has it, else from acres. */
export const labelKm2 = (rec) => rec.km2 || rec.acres / 247.105;

/** The one entry point for drawing a place: js/plate.js and scripts/check.mjs both call this. */
export const layoutFor = (shape, rec) => planLayout(shape, labelKm2(rec), { official: isOfficial(rec.kind) });
