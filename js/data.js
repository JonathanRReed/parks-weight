export const KINDS = [
  { id: "national_park", label: "National parks", one: "National park" },
  { id: "national_monument", label: "National monuments", one: "National monument" },
  { id: "national_recreation", label: "Recreation areas and shores", one: "Recreation area or shore" },
  { id: "national_forest", label: "National forests", one: "National forest" },
  { id: "state_forest", label: "State forests", one: "State forest" },
  { id: "state_park", label: "State parks", one: "State park" },
];

const KIND_BY_ID = Object.fromEntries(KINDS.map((k) => [k.id, k]));
export const kindLabel = (id) => KIND_BY_ID[id]?.one ?? "Place";
export const kindPlural = (id) => KIND_BY_ID[id]?.label ?? "Places";

export const places = [];
const byKey = new Map();
const kindTotals = {};

function add(place) {
  places.push(place);
  byKey.set(place.id, place);
  byKey.set(place.name.toLowerCase(), place);
  kindTotals[place.kind] = (kindTotals[place.kind] || 0) + 1;
}

// Old ids that still arrive from saved lists and shared links. Chiricahua became a national park in 2026.
// A Map, so keys like "constructor" never match, keyed in lowercase because getPlace ignores case.
const ID_ALIASES = new Map([["national-monument-az-chiricahua-national-monument", "chiricahua"]]);
export const aliasOf = (key) => ID_ALIASES.get(String(key).toLowerCase());

export function getPlace(key) {
  if (!key) return undefined;
  const id = aliasOf(key) ?? key;
  return byKey.get(id) || byKey.get(String(id).toLowerCase());
}
export const kindTotal = (kind) => kindTotals[kind] || 0;

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function cleanDescription(text) {
  return (text || "").replace(/\s*\(\s*$/, "").trim();
}

function normalize(meta, kind, shape) {
  return {
    id: meta.slug || meta.name,
    name: meta.name,
    kind,
    states: meta.states || [],
    acres: meta.acres,
    km2: meta.km2,
    lat: typeof meta.lat === "number" ? meta.lat : null,
    lon: typeof meta.lon === "number" ? meta.lon : null,
    year: meta.year || null,
    visitors: meta.visitors || 0,
    visitsIncludePreserve: Boolean(meta.visitsIncludePreserve),
    rank: meta.rank,
    wiki: meta.wiki || "",
    description: kind === "national_park" ? cleanDescription(meta.description) : "",
    shape,
  };
}

export async function loadCore() {
  const [meta, geo] = await Promise.all([json("parks.json"), json("shapes.json")]);
  const shapes = Object.fromEntries(geo.parks.map((s) => [s.name, s]));
  meta.filter((p) => shapes[p.name]).forEach((p) => add(normalize(p, "national_park", shapes[p.name])));
  if (!places.length) throw new Error("no national parks loaded");
}

let landsPromise;
export function loadLands() {
  landsPromise ??= Promise.all([json("lands.json"), json("land-shapes.json")]).then(([meta, geo]) => {
    meta.forEach((m, i) => {
      const shape = geo.lands[i];
      if (shape?.d) add(normalize(m, m.kind, shape));
    });
  });
  return landsPromise;
}

export const landsLoaded = () => landsPromise !== undefined && places.length > kindTotal("national_park");

export function ordered(a, b) {
  return a.acres >= b.acres ? [a, b] : [b, a];
}

let sortedCache = { size: -1, asc: [], desc: null, name: null };
const collator = new Intl.Collator();

function ensureSizeCache() {
  if (sortedCache.size !== places.length) {
    const asc = places.slice().sort((a, b) => a.acres - b.acres);
    sortedCache = { size: places.length, asc, desc: null, name: null };
  }
}

export function bySize() {
  ensureSizeCache();
  return sortedCache.asc;
}

export function bySizeDesc() {
  ensureSizeCache();
  if (!sortedCache.desc) sortedCache.desc = sortedCache.asc.slice().reverse();
  return sortedCache.desc;
}

export function byName() {
  ensureSizeCache();
  if (!sortedCache.name) sortedCache.name = places.slice().sort((a, b) => collator.compare(a.name, b.name));
  return sortedCache.name;
}

const searchCache = new WeakMap();
export function searchMeta(place) {
  let hit = searchCache.get(place);
  if (!hit) {
    const name = place.name.toLowerCase();
    const states = place.states.join(" ").toLowerCase();
    const text = states ? `${name} ${states}` : name;
    hit = { name, text, chooser: `${text} ${place.kind.replace("_", " ")}` };
    searchCache.set(place, hit);
  }
  return hit;
}

export function sizeNeighbors(place) {
  const list = bySize();
  const i = list.indexOf(place);
  return { smaller: list[i - 1], larger: list[i + 1] };
}

let statesCache = { size: -1, map: new Map() };
export function allStates(kind) {
  const key = kind || "all";
  if (statesCache.size !== places.length) statesCache = { size: places.length, map: new Map() };
  let hit = statesCache.map.get(key);
  if (!hit) {
    const set = new Set();
    places.forEach((p) => {
      if (key === "all" || p.kind === key) p.states.forEach((s) => set.add(s));
    });
    hit = [...set].sort();
    statesCache.map.set(key, hit);
  }
  return hit;
}

const listFormat = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
export const stateList = (states) => listFormat.format(states);
export const placeLine = (p) => (p.states.length ? `${kindLabel(p.kind)} in ${stateList(p.states)}` : kindLabel(p.kind));
