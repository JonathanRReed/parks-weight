import { KINDS, getPlace } from "./data.js";
import { el, esc, fmt } from "./util.js";
import { forEachPoint, layoutFor, midpoint } from "./layout.js";

const KM_PER_UNIT = 0.04;
const PX_PER_MILE_PER_SCALE = (1 / KM_PER_UNIT) * 1.609344;
const NICE_MILES = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const PALETTE_KEYS = ["paper", "paper-2", "ink", "ink-soft", "big", "small", "accent", "accent-ink", ...KINDS.map((k) => `k-${k.id}`)];

export const livePalette = Object.fromEntries(PALETTE_KEYS.map((k) => [k, `var(--${k})`]));
// Average advance of a place name at 19px, used to decide whether a label fits in the margin.
const LABEL_ADVANCE = { classic: 9.3, dyslexic: 12.6 };
export const liveFonts = {
  serif: "var(--serif)",
  sans: "var(--sans)",
  ital: "var(--ital)",
  get advance() {
    return LABEL_ADVANCE[document.documentElement.dataset.font] ?? 7.8;
  },
};
export const exportFonts = {
  serif: "'Instrument Serif', Georgia, serif",
  sans: "'Hanken Grotesk', system-ui, sans-serif",
  ital: "italic",
  advance: 7.8,
};

const paletteCache = new Map();
export function readPalette(theme) {
  let pal = paletteCache.get(theme);
  if (pal) return pal;
  const probe = document.createElement("div");
  probe.dataset.theme = theme;
  probe.hidden = true;
  document.body.append(probe);
  const styles = getComputedStyle(probe);
  pal = Object.fromEntries(PALETTE_KEYS.map((k) => [k, styles.getPropertyValue(`--${k}`).trim()]));
  probe.remove();
  paletteCache.set(theme, pal);
  return pal;
}

const layouts = new WeakMap();

// The keep-or-trim rule for far-flung places lives in layout.js, so scripts/check.mjs can test
// exactly what the plates draw.
function layoutOf(place) {
  const { shape } = place;
  let hit = layouts.get(shape);
  if (!hit) {
    const { d, bbox } = shape;
    if (d.charCodeAt(0) === 77 && d.indexOf("M", 1) === -1) {
      hit = { d, box: bbox, dx: 0, dy: 0, scattered: false, spread: false, span: 0, kept: 1 };
    } else {
      // The label decides which pieces are drawn; see planLayout.
      hit = layoutFor(shape, place);
    }
    layouts.set(shape, hit);
  }
  return hit;
}

const placedBox = (l) => [l.box[0] + l.dx, l.box[1] + l.dy, l.box[2] + l.dx, l.box[3] + l.dy];

export const shapeD = (place) => layoutOf(place).d;

export function scatterNote(place) {
  const l = layoutOf(place);
  if (!l.scattered && !l.spread) return "";
  const miles = Math.max(1, Math.round((l.span * KM_PER_UNIT) / 1.609344));
  return l.scattered
    ? `${place.name} is made of pieces spread over about ${fmt(miles)} miles, so the plate draws only its largest cluster.`
    : `${place.name} is made of pieces spread over about ${fmt(miles)} miles. The plate draws every piece at true size.`;
}

export function fitBox(place, pad = 1.18) {
  const [x1, y1, x2, y2] = layoutOf(place).box;
  const size = Math.max(x2 - x1, y2 - y1, 24) * pad;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  return `${cx - size / 2} ${cy - size / 2} ${size} ${size}`;
}

const spanOf = (b) => Math.max(b[2] - b[0], b[3] - b[1]);

// Same-scale thumbnails. A card thumb is about 136px wide on every layout, so these fractions
// of the shared viewBox match the compare plate's rule: an outline under 16px gets a 13px ring.
const SPECK = 0.12;
const RING = 0.095;

/**
 * The one viewBox side that fits the widest place in `list` in its card, padded as fitBox pads
 * a lone place. Only the outlines that could be the widest are parsed: a place's raw bbox is never
 * smaller than its laid-out box, so once raw spans drop below the best laid-out span, stop.
 * `specks` counts places sure to be under the ring threshold (by raw bbox, so it never overcounts).
 */
export function sameScale(list) {
  const raw = list.map((p) => [spanOf(p.shape.bbox), p]).sort((a, b) => b[0] - a[0]);
  let widest = 24;
  for (const [span, p] of raw) {
    if (span <= widest) break;
    widest = Math.max(widest, spanOf(layoutOf(p).box));
  }
  const side = widest * 1.18;
  const specks = raw.reduce((n, [span]) => n + (span < SPECK * side ? 1 : 0), 0);
  return { side, specks };
}

/**
 * A card thumbnail. With no `side` the outline is fitted to its card. With a shared `side` every
 * outline is drawn at that one scale, and one too small to see gets a ring that marks where it is.
 * The ring is a locator in screen pixels; the outline inside it stays at its true size.
 */
export function thumb(place, side = 0) {
  const path = el("path", { d: shapeD(place), style: `fill:var(--k-${place.kind})` });
  if (!side) return el("svg", { class: "thumb", viewBox: fitBox(place), "aria-hidden": "true", focusable: "false" }, path);
  const box = layoutOf(place).box;
  const [cx, cy] = midpoint(box);
  const ring =
    spanOf(box) < SPECK * side
      ? el("circle", { class: "locator", cx, cy, r: (RING * side).toFixed(2), style: `stroke:var(--k-${place.kind})` })
      : null;
  return el(
    "svg",
    { class: "thumb", viewBox: `${cx - side / 2} ${cy - side / 2} ${side} ${side}`, "aria-hidden": "true", focusable: "false" },
    path,
    ring,
  );
}

export function updateThumbScale(svg, place, side = 0) {
  let ring = svg.querySelector(".locator");
  if (!side) {
    svg.setAttribute("viewBox", fitBox(place));
    if (ring) ring.remove();
    return;
  }
  const box = layoutOf(place).box;
  const [cx, cy] = midpoint(box);
  svg.setAttribute("viewBox", `${cx - side / 2} ${cy - side / 2} ${side} ${side}`);
  if (spanOf(box) < SPECK * side) {
    const r = (RING * side).toFixed(2);
    if (!ring) {
      ring = el("circle", { class: "locator", cx, cy, r, style: `stroke:var(--k-${place.kind})` });
      svg.append(ring);
    } else {
      ring.setAttribute("cx", cx);
      ring.setAttribute("cy", cy);
      ring.setAttribute("r", r);
    }
  } else if (ring) {
    ring.remove();
  }
}

const edgeCache = new Map();
function edgePoint(place, side) {
  const key = `${place.id}:${side}`;
  if (edgeCache.has(key)) return edgeCache.get(key);
  const l = layoutOf(place);
  let best = null;
  forEachPoint(l.d, (x, y) => {
    if (!best || (side === "left" ? x < best[0] : x > best[0])) best = [x, y];
  });
  const point = best ? [best[0] + l.dx, best[1] + l.dy] : [0, 0];
  edgeCache.set(key, point);
  return point;
}

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let plateCount = 0;
const n1 = (v) => Math.round(v * 10) / 10;

function contourPath(width, height, m, rand) {
  const lines = 5;
  let d = "";
  for (let i = 0; i < lines; i++) {
    const y = m + 6 + ((height - 2 * m - 12) * (i + 0.6)) / (lines + 0.2);
    const amp = 10 + rand() * 16;
    const x0 = m + 4;
    const x3 = width - m - 4;
    const w = (x3 - x0) / 3;
    d += `M${x0} ${n1(y)}`;
    for (let k = 0; k < 3; k++) {
      const a = (rand() - 0.5) * 2 * amp;
      const b = (rand() - 0.5) * 2 * amp;
      d += `C${n1(x0 + w * k + w * 0.35)} ${n1(y + a)} ${n1(x0 + w * k + w * 0.7)} ${n1(y + b)} ${n1(x0 + w * (k + 1))} ${n1(y + (rand() - 0.5) * amp * 0.6)}`;
    }
  }
  return d;
}

function tickPath(width, height, m) {
  let d = "";
  const inset = m + 4;
  for (let x = inset + 12, i = 0; x < width - inset - 6; x += 12, i++) {
    const len = i % 5 === 4 ? 6 : 3;
    d += `M${x} ${inset}v${len}M${x} ${height - inset}v${-len}`;
  }
  return d;
}

const NICE_FEET = [1, 2, 5, 10, 20, 50, 100, 200];
const fmtMiles = (miles) => (miles < 1 ? String(miles) : fmt(miles));

// The longest round step that fits in `max` px. Miles (with km) down to 0.05 mile. Places under
// an acre or so need less than that, so the bar steps down to feet (with meters).
function pickStep(pxPerMile, max) {
  if (NICE_MILES[0] * pxPerMile <= max) {
    const miles = NICE_MILES.reduce((best, m) => (m * pxPerMile <= max ? m : best), NICE_MILES[0]);
    const km = miles * 1.609344;
    return { px: miles * pxPerMile, main: `${fmtMiles(miles)} mi`, soft: `${km >= 1 ? fmt(km) : fmt(km, 1)} km`, spoken: `${fmtMiles(miles)} ${miles === 1 ? "mile" : "miles"}` };
  }
  const pxPerFoot = pxPerMile / 5280;
  const feet = NICE_FEET.reduce((best, f) => (f * pxPerFoot <= max ? f : best), NICE_FEET[0]);
  const meters = feet * 0.3048;
  return { px: feet * pxPerFoot, main: `${feet} ft`, soft: `${fmt(meters, meters < 10 ? 1 : 0)} m`, spoken: `${feet} ${feet === 1 ? "foot" : "feet"}` };
}

// The plate's scale bar: a bracket with a midpoint tick, the step under it, metric beside it in soft ink.
function scaleBar(bx, by, pxPerMile, pal, sans, max = 150) {
  const ink = pal.ink;
  const step = pickStep(pxPerMile, max);
  const barW = step.px;
  return {
    spoken: step.spoken,
    markup:
      `<path d="M${bx} ${by - 6}V${by}H${n1(bx + barW)}V${by - 6}M${n1(bx + barW / 2)} ${by - 4}V${by}" style="fill:none;stroke:${ink};stroke-width:1.2"/>` +
      `<text x="${bx}" y="${by + 12}" style="font:12px ${sans};fill:${ink}">0</text>` +
      `<text x="${n1(bx + barW)}" y="${by + 12}" text-anchor="middle" style="font:12px ${sans};fill:${ink}">${step.main}</text>` +
      `<text x="${n1(bx + barW + 10)}" y="${by}" style="font:12px ${sans};fill:${pal["ink-soft"]}">${step.soft}</text>`,
    width: barW,
  };
}

/** One scale bar for a grid of same-scale thumbs, each `thumbPx` wide on screen showing `side` units. */
export function gridScaleBar(side, thumbPx) {
  const bar = scaleBar(1, 9, (thumbPx / side) * PX_PER_MILE_PER_SCALE, livePalette, liveFonts.sans, 120);
  const width = Math.ceil(bar.width + 70);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 26" width="${width}" height="26" role="img" aria-label="Scale bar, ${bar.spoken}">${bar.markup}</svg>`;
}

/**
 * Yellowstone, as a yardstick on single-place plates, when the two are close enough in size that
 * both stay legible at one scale: between 1/40 and 40 times the area. Never on Yellowstone itself.
 */
export function yardstickFor(place) {
  const yellowstone = getPlace("yellowstone");
  if (!yellowstone || yellowstone === place || !(place.acres > 0)) return null;
  const ratio = place.acres / yellowstone.acres;
  return ratio >= 1 / 40 && ratio <= 40 ? yellowstone : null;
}

export function plateFrame({ width, height, pal, seed, m = 10 }) {
  const ink = pal.ink;
  const rand = rng(hashSeed(seed));
  return (
    `<rect width="${width}" height="${height}" style="fill:${pal.paper}"/>` +
    `<path d="${contourPath(width, height, m, rand)}" style="fill:none;stroke:${ink};stroke-opacity:.1;stroke-width:1"/>` +
    `<rect x="${m}" y="${m}" width="${width - 2 * m}" height="${height - 2 * m}" style="fill:none;stroke:${ink};stroke-width:1"/>` +
    `<rect x="${m + 4}" y="${m + 4}" width="${width - 2 * m - 8}" height="${height - 2 * m - 8}" style="fill:none;stroke:${ink};stroke-opacity:.55;stroke-width:.6"/>` +
    `<path d="${tickPath(width, height, m)}" style="fill:none;stroke:${ink};stroke-opacity:.5;stroke-width:.8"/>`
  );
}

const REF_LABELS = ["Yellowstone, same scale", "Yellowstone"];
const REF_LABEL_ROOM = 20;

export function plateSvg({ big, small = null, ref = null, width, height, pal, fonts, seed = "", labels = true, title = "", fill = null }) {
  const id = `p${++plateCount}`;
  const m = 10;
  // `ref` is a reference outline (Yellowstone) for single-place plates. It is drawn beside the
  // place, never over it, at the same scale, as a thin dashed outline with no fill or shadow.
  const yard = small ? null : ref;
  const area = { x0: m + 20, y0: m + 20, x1: width - m - 20, y1: height - m - 42 - (yard ? REF_LABEL_ROOM : 0) };
  const shapes = small ? [big, small] : [big];
  const lay = new Map(shapes.map((p) => [p, layoutOf(p)]));
  const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const fitScale = (b) => Math.min((area.x1 - area.x0) / Math.max(b[2] - b[0], 1), (area.y1 - area.y0) / Math.max(b[3] - b[1], 1));
  let box = shapes.reduce((acc, p) => union(acc, placedBox(lay.get(p))), [Infinity, Infinity, -Infinity, -Infinity]);

  // Put the reference to the right of the place or below it, whichever lets the pair draw larger.
  // refAt is the shift applied to the reference's placed box; refSide records which way it went.
  let refLay = null;
  let refAt = [0, 0];
  let refSide = "right";
  if (yard) {
    refLay = layoutOf(yard);
    const a = box;
    const b = placedBox(refLay);
    const gap = 0.15 * Math.max(spanOf(a), spanOf(b));
    const right = [a[2] + gap - b[0], (a[1] + a[3]) / 2 - (b[1] + b[3]) / 2];
    const below = [(a[0] + a[2]) / 2 - (b[0] + b[2]) / 2, a[3] + gap - b[1]];
    const shifted = ([x, y]) => [b[0] + x, b[1] + y, b[2] + x, b[3] + y];
    const useBelow = fitScale(union(a, shifted(below))) > fitScale(union(a, shifted(right)));
    refAt = useBelow ? below : right;
    refSide = useBelow ? "below" : "right";
    box = union(a, shifted(refAt));
  }
  const s = fitScale(box);
  const tx = (area.x0 + area.x1) / 2 - ((box[0] + box[2]) / 2) * s;
  const ty = (area.y0 + area.y1) / 2 - ((box[1] + box[3]) / 2) * s;
  const toPx = ([x, y]) => [tx + x * s, ty + y * s];
  const ink = pal.ink;
  const pathStyle = (extra) => `vector-effect:non-scaling-stroke;stroke-linejoin:round;${extra}`;
  const group = (inner) => `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s})">${inner}</g>`;
  const hatchStep = 7 / s;

  const bigFill = fill?.big || pal.big;
  const smallFill = fill?.small || pal.small;
  const moved = (l) => (l.scattered ? ` transform="translate(${l.dx.toFixed(1)} ${l.dy.toFixed(1)})"` : "");
  const shapePath = (p, role, style) => `<path${role ? ` data-role="${role}"` : ""} d="${lay.get(p).d}"${moved(lay.get(p))} style="${style}"/>`;
  const shadowPaths = shapes.map((p) => `<path d="${lay.get(p).d}"${moved(lay.get(p))}/>`).join("");
  const clipped = [...lay.values()].some((l) => l.scattered);
  const clip = clipped ? ` clip-path="url(#${id}c)"` : "";
  const parts = [];

  const inner = m + 5;
  parts.push(`<defs>${clipped ? `<clipPath id="${id}c"><rect x="${inner}" y="${inner}" width="${width - 2 * inner}" height="${height - 2 * inner}"/></clipPath>` : ""}<pattern id="${id}h" patternUnits="userSpaceOnUse" width="${hatchStep.toFixed(3)}" height="${hatchStep.toFixed(3)}" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${hatchStep.toFixed(3)}" style="stroke:${ink};stroke-opacity:.3;stroke-width:${(0.9 / s).toFixed(4)}"/></pattern></defs>`);
  parts.push(plateFrame({ width, height, pal, seed: seed || big.id }));

  parts.push(`<g${clip}><g transform="translate(3 3)" style="fill:${ink};fill-opacity:.17;stroke:none">${group(shadowPaths)}</g></g>`);
  parts.push(
    `<g${clip}>` +
      group(
        shapePath(big, "big", pathStyle(`fill:${bigFill};stroke:${ink};stroke-width:1.3`)) +
          shapePath(big, "big", pathStyle(`fill:url(#${id}h);stroke:none`)) +
          (small ? shapePath(small, "small", pathStyle(`fill:${smallFill};stroke:${ink};stroke-width:1.3`)) : ""),
      ) +
      `</g>`,
  );

  if (yard) {
    const [rx, ry] = [refLay.dx + refAt[0], refLay.dy + refAt[1]];
    const dash = `${(5 / s).toFixed(3)} ${(3.5 / s).toFixed(3)}`;
    parts.push(
      group(
        `<path data-ref="yellowstone" d="${refLay.d}" transform="translate(${rx.toFixed(1)} ${ry.toFixed(1)})" style="fill:none;stroke:${pal["ink-soft"]};stroke-width:${(1 / s).toFixed(4)};stroke-dasharray:${dash};stroke-linejoin:round"/>`,
      ),
    );
  }

  let ringed = false;
  if (small) {
    const sb = placedBox(lay.get(small));
    if (Math.max(sb[2] - sb[0], sb[3] - sb[1]) * s < 16) {
      ringed = true;
      const [cx, cy] = toPx([(sb[0] + sb[2]) / 2, (sb[1] + sb[3]) / 2]);
      parts.push(`<circle cx="${n1(cx)}" cy="${n1(cy)}" r="13" style="fill:none;stroke:${smallFill};stroke-width:2"/>`);
    }
  }

  const serif = fonts.serif;
  const sans = fonts.sans;
  const ital = fonts.ital ?? "italic";
  const advance = fonts.advance ?? 7.8;

  const clampY = (y) => Math.min(Math.max(y, m + 26), height - m - 50);
  const callout = (n, name, point, side, ringed = false) => {
    const r = 10;
    const [px, rawY] = toPx(point);
    const py = clampY(rawY);
    const edge = m + 16;
    const textWidth = name.length * advance;
    const room = side === "left" ? px - edge : width - edge - px;
    const dot = `<circle cx="${n1(px)}" cy="${n1(rawY)}" r="3.2" style="fill:${ink}"/>`;
    const badge = (cx, cy) =>
      `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${r}" style="fill:${pal.paper};stroke:${ink};stroke-width:1"/>` +
      `<text x="${n1(cx)}" y="${n1(cy)}" text-anchor="middle" dominant-baseline="central" style="font:${ital} 14px ${serif};fill:${ink}">${n}</text>`;
    if (!labels || room < 2 * r + 8 + textWidth + 30) {
      const gap = ringed ? 34 : 0;
      const lifted = ringed ? clampY(rawY - gap < m + 26 ? rawY + gap : rawY - gap) : py;
      const cx = side === "left" ? Math.max(px - r - 8, m + r + 8) : Math.min(px + r + 8, width - m - r - 8);
      const link = `<line x1="${n1(px)}" y1="${n1(rawY)}" x2="${n1(cx)}" y2="${n1(lifted)}" style="stroke:${ink};stroke-width:1"/>`;
      const inward = side === "left" ? 1 : -1;
      const haloed = labels
        ? `<text x="${n1(cx + inward * (r + 7))}" y="${n1(lifted)}" text-anchor="${side === "left" ? "start" : "end"}" dominant-baseline="central" style="font:${ital} 19px ${serif};fill:${ink};paint-order:stroke;stroke:${pal.paper};stroke-width:5px;stroke-linejoin:round">${esc(name)}</text>`
        : "";
      return link + dot + badge(cx, lifted) + haloed;
    }
    const dir = side === "left" ? 1 : -1;
    const startX = side === "left" ? edge : width - edge;
    const badgeX = startX + dir * r;
    const textX = startX + dir * (2 * r + 8);
    const lineStart = textX + dir * (textWidth + 8);
    return (
      `<line x1="${n1(lineStart)}" y1="${n1(py)}" x2="${n1(px)}" y2="${n1(rawY)}" style="stroke:${ink};stroke-width:1"/>` +
      dot +
      badge(badgeX, py) +
      `<text x="${n1(textX)}" y="${n1(py)}" text-anchor="${side === "left" ? "start" : "end"}" dominant-baseline="central" style="font:${ital} 19px ${serif};fill:${ink}">${esc(name)}</text>`
    );
  };

  if (yard) {
    // Label under the reference. Beside the place it starts at the outline's left edge so it runs
    // away from the place; below the place it is centered. Either way it stays inside the frame
    // and clear of the north arrow in the bottom right corner. On a narrow plate where the full
    // label would have to slide back over the place, it shortens to the name alone.
    const rb = placedBox(refLay);
    const [left] = toPx([rb[0] + refAt[0], rb[1] + refAt[1]]);
    const [rightPx, bottom] = toPx([rb[2] + refAt[0], rb[3] + refAt[1]]);
    const size = 14;
    const limit = width - m - 40;
    const startFor = (w) => (refSide === "right" ? left : (left + rightPx) / 2 - w / 2);
    const widthOf = (text) => text.length * advance * (size / 19);
    const text = REF_LABELS.find((t) => startFor(widthOf(t)) + widthOf(t) <= limit) ?? REF_LABELS[1];
    const x = Math.max(Math.min(startFor(widthOf(text)), limit - widthOf(text)), m + 16);
    const y = Math.min(bottom + 16, height - m - 46);
    parts.push(
      `<text x="${n1(x)}" y="${n1(y)}" style="font:${ital} ${size}px ${serif};fill:${pal["ink-soft"]};paint-order:stroke;stroke:${pal.paper};stroke-width:4px;stroke-linejoin:round">${text}</text>`,
    );
  }

  if (small) {
    parts.push(callout(1, big.name, edgePoint(big, "left"), "left"));
    parts.push(callout(2, small.name, edgePoint(small, "right"), "right", ringed));
  }

  parts.push(scaleBar(m + 20, height - m - 20, s * PX_PER_MILE_PER_SCALE, pal, sans).markup);

  const nx = width - m - 26;
  const ny = height - m - 40;
  parts.push(
    `<path d="M${nx} ${ny - 12}L${nx + 6} ${ny + 8}L${nx} ${ny + 4}L${nx - 6} ${ny + 8}Z" style="fill:${ink}"/>` +
      `<text x="${nx}" y="${ny + 22}" text-anchor="middle" style="font:${ital} 14px ${serif};fill:${ink}">N</text>`,
  );

  const label =
    title ||
    (small ? `${big.name} and ${small.name} drawn at the same scale` : yard ? `${big.name} outline, with Yellowstone's outline beside it at the same scale` : `${big.name} outline`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}">${parts.join("")}</svg>`;
}

function plateMetrics(big, small, width, height, overlay) {
  const pair = [layoutOf(big), layoutOf(small)];
  const [a, b] = pair.map(({ box }) => [box[2] - box[0], box[3] - box[1]]);
  const gap = overlay ? 0 : Math.max(26, width * .095);
  const span = overlay ? Math.max(a[0], b[0]) : a[0] + b[0];
  const scale = Math.min((width - 36 - gap) / Math.max(1, span), (height - 32) / Math.max(1, a[1], b[1]));
  const offset = overlay ? [0, 0] : [-(b[0] * scale + gap) / 2, (a[0] * scale + gap) / 2];
  return { pair, scale, offset };
}

function plateScaleMarkup(width, scale) {
  const bar = scaleBar(3, 10, scale * PX_PER_MILE_PER_SCALE, livePalette, liveFonts.sans, Math.min(width * .23, 100));
  return `<svg width="${Math.ceil(bar.width + 76)}" height="28" role="img" aria-label="Scale bar, ${bar.spoken}">${bar.markup}</svg>`;
}

// The live comparison uses the same layout and distance units as the printable plates.
// Translate each drawing independently, but scale the pair exactly once.
export function comparisonPlate(big, small, width, height, overlay, scene) {
  const id = `pair${++plateCount}`;
  const { pair, scale, offset } = plateMetrics(big, small, width, height, overlay);

  function specimen(place, i, role) {
    const { box, d } = pair[i];
    const [cx, cy] = midpoint(box);
    const side = spanOf(box);
    const key = id + role;
    const tiny = side * scale < 16;
    const x = width / 2 + offset[i];
    const y = height / 2;
    const art = tiny ? "" : `<g clip-path="url(#${key}clip)">
      <g transform="translate(${cx - side / 2} ${cy - side / 2}) scale(${side / 400})">${scene(place, key + "pine", role)}</g>
    </g>`;
    return `<g data-role="${role}" data-tiny="${tiny ? "1" : "0"}" transform="translate(${x} ${y})">
      <defs>
        <path id="${key}" d="${d}"/>
        <clipPath id="${key}clip"><use href="#${key}"/></clipPath>
      </defs>
      ${tiny ? '<circle r="13" fill="transparent" stroke="currentColor" stroke-width="2"/>' : ""}
      <g data-scale="1" transform="scale(${scale}) translate(${-cx} ${-cy})">
        <use data-halo="1" href="#${key}" fill="currentColor" stroke="var(--sheet)" stroke-width="${(tiny ? 0 : 6) / scale}" stroke-linejoin="round"/>
        ${art}
        <use class="boundary" href="#${key}" stroke="currentColor" stroke-width="${(tiny ? .6 : 1.6) / scale}" stroke-linejoin="round" fill="transparent"/>
      </g>
    </g>`;
  }
  return {
    drawing: `<svg data-pair="${esc(big.id)}:${esc(small.id)}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(big.name)} and ${esc(small.name)} at the same scale">
      ${specimen(big, 0, "big")}${specimen(small, 1, "small")}
    </svg>`,
    scale: plateScaleMarkup(width, scale),
  };
}

// Reuse existing specimen SVG nodes when only layout mode or container size changes for the same pair.
export function updateComparisonPlate(container, scaleHost, big, small, width, height, overlay) {
  const svg = container.firstElementChild;
  if (!svg || svg.dataset.pair !== `${big.id}:${small.id}`) return false;
  const roles = [svg.querySelector('[data-role="big"]'), svg.querySelector('[data-role="small"]')];
  if (!roles[0] || !roles[1]) return false;
  const { pair, scale, offset } = plateMetrics(big, small, width, height, overlay);
  const tinies = pair.map(({ box }) => (spanOf(box) * scale < 16 ? "1" : "0"));
  if (roles[0].dataset.tiny !== tinies[0] || roles[1].dataset.tiny !== tinies[1]) return false;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  for (let i = 0; i < 2; i++) {
    const tiny = tinies[i] === "1";
    const [cx, cy] = midpoint(pair[i].box);
    const g = roles[i];
    g.setAttribute("transform", `translate(${width / 2 + offset[i]} ${height / 2})`);
    const scaled = g.querySelector('[data-scale="1"]');
    scaled.setAttribute("transform", `scale(${scale}) translate(${-cx} ${-cy})`);
    scaled.querySelector('[data-halo="1"]').setAttribute("stroke-width", String((tiny ? 0 : 6) / scale));
    scaled.querySelector(".boundary").setAttribute("stroke-width", String((tiny ? .6 : 1.6) / scale));
  }
  scaleHost.innerHTML = plateScaleMarkup(width, scale);
  return true;
}
