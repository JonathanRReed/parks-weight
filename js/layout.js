// Outline layout rules, shared by js/plate.js in the browser and scripts/check.mjs in Node.
// Pure functions on a shape record ({ d, bbox }); no DOM.

const SCATTER_RATIO = 10;
const SCATTER_REACH = 5;
// A far-flung place may be trimmed to its largest cluster only when the pieces left out add up
// to no more than this share of its area. Past that, every piece is drawn, however empty the plate.
export const TRIM_LIMIT = 0.1;

export function parseRings(d) {
  const rings = [];
  for (const chunk of d.split("M")) {
    const nums = chunk.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 6) continue;
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    let twice = 0;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = +nums[i];
      const y = +nums[i + 1];
      const j = (i + 2) % nums.length;
      twice += x * +nums[j + 1] - +nums[j] * y;
      bbox[0] = Math.min(bbox[0], x);
      bbox[1] = Math.min(bbox[1], y);
      bbox[2] = Math.max(bbox[2], x);
      bbox[3] = Math.max(bbox[3], y);
    }
    rings.push({ d: `M${chunk}`, area: Math.abs(twice) / 2, bbox });
  }
  return rings;
}

export const midpoint = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/**
 * How a shape is drawn. Places made of far-flung pieces (the California coastal rocks, for one)
 * would shrink a plate to dots, so when the pieces outside the largest cluster are only a sliver
 * of the place (TRIM_LIMIT or less), the plate frames that cluster, re-centered on the origin
 * (`scattered`). When they are more than a sliver, every piece is drawn (`spread`), because a
 * shared-scale view must never show a place smaller than it is.
 * `kept` is the share of the outline's area that is drawn.
 */
export function planLayout(shape) {
  const whole = { d: shape.d, box: shape.bbox, dx: 0, dy: 0, scattered: false, spread: false, span: 0, kept: 1 };
  if (shape.d.indexOf("M", 1) <= 0) return whole;
  const rings = parseRings(shape.d);
  const total = rings.reduce((sum, r) => sum + r.area, 0);
  const span = Math.max(shape.bbox[2] - shape.bbox[0], shape.bbox[3] - shape.bbox[1]);
  if (rings.length < 2 || !(total > 0) || span <= SCATTER_RATIO * Math.sqrt(total)) return whole;
  rings.sort((a, b) => b.area - a.area);
  const [lx, ly] = midpoint(rings[0].bbox);
  const reach = SCATTER_REACH * Math.sqrt(total);
  const kept = rings.filter((r) => {
    const [x, y] = midpoint(r.bbox);
    return Math.hypot(x - lx, y - ly) <= reach;
  });
  if (kept.length === rings.length) return whole;
  const keptArea = kept.reduce((sum, r) => sum + r.area, 0);
  if (total - keptArea > TRIM_LIMIT * total) return { ...whole, spread: true, span };
  const box = kept.reduce(
    (acc, r) => [Math.min(acc[0], r.bbox[0]), Math.min(acc[1], r.bbox[1]), Math.max(acc[2], r.bbox[2]), Math.max(acc[3], r.bbox[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const [cx, cy] = midpoint(box);
  return { d: kept.map((r) => r.d).join(""), box, dx: -cx, dy: -cy, scattered: true, spread: false, span, kept: keptArea / total };
}
