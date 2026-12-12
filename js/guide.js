import { $, debounce, el, fmt, icon, areaText } from "./util.js";
import { KINDS, allStates, byName, bySize, bySizeDesc, getPlace, kindTotal, landsLoaded, placeLine, places, searchMeta } from "./data.js";
import { gridScaleBar, sameScale, thumb, updateThumbScale } from "./plate.js";
import { onChange, saved, toggleSaved, toggleVisited, visited } from "./store.js";

const PAGE = 48;

const STATUS = [
  { id: "all", label: "Everything" },
  { id: "visited", label: "Been there" },
  { id: "saved", label: "Saved" },
  { id: "todo", label: "Not yet" },
];

const SORTS = {
  large: { label: "Largest first", list: bySizeDesc },
  small: { label: "Smallest first", list: bySize },
  name: { label: "A to Z", list: byName },
};

const filters = { kind: "all", status: "all", state: "", q: "", sort: "large", limit: PAGE };

// "Same scale" lives in memory only, off on every visit. When on, `shared` holds the one scale
// for the whole filtered list, so loading more cards never changes it.
let sameScaleOn = false;
let shared = null;

function filteredPlaces() {
  const source = SORTS[filters.sort].list();
  const tokens = filters.q ? filters.q.split(/\s+/).filter(Boolean) : null;
  const kind = filters.kind;
  const state = filters.state;
  const status = filters.status;
  const out = [];
  for (let i = 0; i < source.length; i++) {
    const p = source[i];
    if (kind !== "all" && p.kind !== kind) continue;
    if (state && !p.states.includes(state)) continue;
    if (status === "visited" && !visited.has(p.id)) continue;
    if (status === "saved" && !saved.has(p.id)) continue;
    if (status === "todo" && visited.has(p.id)) continue;
    if (tokens) {
      const hay = searchMeta(p).text;
      let ok = true;
      for (let j = 0; j < tokens.length; j++) {
        if (!hay.includes(tokens[j])) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    out.push(p);
  }
  return out;
}

export function initGuide(ctx) {
  const passport = $("#passport");
  const controls = $("#guideControls");
  const grid = $("#guideGrid");
  const section = grid.closest("section");
  const count = $("#guideCount");
  const more = $("#guideMore");
  const scaleHost = $("#guideScale");

  const isVisible = () => !section.hidden;
  let dirty = true;
  let passportNodes = null;
  let controlsBuilt = false;
  let kindChips = null;
  let statusChips = null;
  let stateSelectEl = null;
  let sortSelectEl = null;
  let searchEl = null;
  let sameScaleBtn = null;
  let stateOptionsKey = "";
  let currentList = [];
  let renderedCount = 0;
  const renderedCards = new Map();

  function renderPassport() {
    if (!passportNodes) {
      passportNodes = new Map();
      const items = KINDS.map((k) => {
        const countEl = el("span", { class: "stat-count" }, "");
        const meterEl = el("span", { class: "meter", "aria-hidden": "true" });
        passportNodes.set(k.id, { countEl, meterEl });
        return el("div", { class: "stat" }, el("span", { class: "stat-name" }, k.label), countEl, meterEl);
      });
      passport.replaceChildren(...items);
    }
    const seenByKind = Object.create(null);
    for (const id of visited) {
      const p = getPlace(id);
      if (p) seenByKind[p.kind] = (seenByKind[p.kind] || 0) + 1;
    }
    for (const k of KINDS) {
      const total = kindTotal(k.id);
      const seen = seenByKind[k.id] || 0;
      const { countEl, meterEl } = passportNodes.get(k.id);
      countEl.textContent = total ? `${fmt(seen)} of ${fmt(total)}` : "Loading…";
      meterEl.setAttribute("style", `--kind:var(--k-${k.id});--fill:${total ? (seen / total) * 100 : 0}%`);
    }
  }

  function syncStateOptions() {
    const key = `${filters.kind}:${places.length}`;
    if (stateOptionsKey === key) {
      stateSelectEl.value = filters.state;
      return;
    }
    stateOptionsKey = key;
    stateSelectEl.replaceChildren(
      el("option", { value: "" }, "All states"),
      ...allStates(filters.kind).map((s) => el("option", { value: s, selected: s === filters.state }, s)),
    );
    // A new land type may have no entries in the previously selected state.
    filters.state = stateSelectEl.value;
  }

  function renderControls() {
    if (!controlsBuilt) {
      controlsBuilt = true;
      const rerun = () => {
        filters.limit = PAGE;
        renderControls();
        renderList();
      };
      kindChips = new Map();
      const makeKindChip = (id, label) => {
        const btn = el(
          "button",
          {
            type: "button",
            class: "chip",
            "aria-pressed": String(filters.kind === id),
            "data-focus": `kind:${id}`,
            onclick: () => {
              filters.kind = id;
              rerun();
            },
          },
          label,
        );
        kindChips.set(id, btn);
        return btn;
      };
      statusChips = new Map();
      const makeStatusChip = (s) => {
        const btn = el(
          "button",
          {
            type: "button",
            class: "chip",
            "aria-pressed": String(filters.status === s.id),
            "data-focus": `status:${s.id}`,
            onclick: () => {
              filters.status = s.id;
              rerun();
            },
          },
          s.label,
        );
        statusChips.set(s.id, btn);
        return btn;
      };
      stateSelectEl = el("select", {
        "aria-label": "State",
        "data-focus": "state",
        onchange: (e) => {
          filters.state = e.target.value;
          rerun();
        },
      });
      sortSelectEl = el(
        "select",
        {
          "aria-label": "Sort",
          "data-focus": "sort",
          onchange: (e) => {
            filters.sort = e.target.value;
            rerun();
          },
        },
        ...Object.entries(SORTS).map(([id, s]) => el("option", { value: id, selected: id === filters.sort }, s.label)),
      );
      searchEl = el("input", {
        type: "search",
        placeholder: "Search by name or state",
        "aria-label": "Search places",
        "data-focus": "search",
        value: filters.q,
        autocomplete: "off",
        oninput: debounce((e) => {
          filters.q = e.target.value.trim().toLowerCase();
          filters.limit = PAGE;
          renderList();
        }, 120),
      });
      sameScaleBtn = el(
        "button",
        {
          type: "button",
          class: "chip",
          "aria-pressed": String(sameScaleOn),
          "data-focus": "same-scale",
          onclick: () => {
            sameScaleOn = !sameScaleOn;
            sameScaleBtn.setAttribute("aria-pressed", String(sameScaleOn));
            updateScaleMode();
          },
        },
        "Same scale",
      );
      controls.replaceChildren(
        el("label", { class: "search" }, icon("search"), searchEl),
        el(
          "div",
          { class: "chips", role: "group", "aria-label": "Type" },
          makeKindChip("all", "All types"),
          ...KINDS.map((k) => makeKindChip(k.id, k.label)),
        ),
        el(
          "div",
          { class: "map-row" },
          el("div", { class: "chips", role: "group", "aria-label": "Status" }, ...STATUS.map(makeStatusChip)),
          el("label", { class: "select" }, stateSelectEl),
          el("label", { class: "select" }, sortSelectEl),
          sameScaleBtn,
        ),
      );
    } else {
      for (const [id, btn] of kindChips) btn.setAttribute("aria-pressed", String(filters.kind === id));
      for (const [id, btn] of statusChips) btn.setAttribute("aria-pressed", String(filters.status === id));
      sortSelectEl.value = filters.sort;
      sameScaleBtn.setAttribute("aria-pressed", String(sameScaleOn));
    }
    syncStateOptions();
  }

  function card(p) {
    const been = visited.has(p.id);
    const isSaved = saved.has(p.id);
    const thumbSvg = thumb(p, shared?.side);
    const visitBtn = el("button", { type: "button", class: "mini", "aria-pressed": String(been), "aria-label": `${p.name}: been here`, title: "Been here", onclick: () => toggleVisited(p.id) }, icon("check"));
    const saveBtn = el("button", { type: "button", class: "mini", "aria-pressed": String(isSaved), "aria-label": `${p.name}: save`, title: "Save", onclick: () => toggleSaved(p.id) }, icon("bookmark"));
    const li = el(
      "li",
      { class: `card${been ? " is-visited" : ""}` },
      el(
        "button",
        { type: "button", class: "card-main", onclick: () => ctx.openPlace(p) },
        el("span", { class: "card-plate" }, thumbSvg),
        el("span", { class: "card-name" }, p.name),
        el("span", { class: "card-meta" }, placeLine(p)),
        el("span", { class: "card-acres" }, `${areaText(p.acres)} acres`),
      ),
      el("div", { class: "card-actions" }, visitBtn, saveBtn),
    );
    renderedCards.set(p.id, { li, place: p, thumbSvg, visitBtn, saveBtn });
    return li;
  }

  function updateCountText() {
    const specks = shared && currentList.length > 1 && shared.specks > currentList.length / 2 ? " Most are too small to see at this scale." : "";
    const note = landsLoaded() ? "" : " Still loading monuments, forests and state parks.";
    count.textContent = currentList.length
      ? `${fmt(currentList.length)} ${currentList.length === 1 ? "place" : "places"}.${specks}${note}`
      : `Nothing matches.${note}`;
  }

  function updateMoreButton() {
    more.hidden = currentList.length <= renderedCount;
    if (!more.hidden) more.textContent = `Show ${Math.min(PAGE, currentList.length - renderedCount)} more`;
  }

  function renderList() {
    currentList = filteredPlaces();
    shared = sameScaleOn && currentList.length ? sameScale(currentList) : null;
    updateCountText();
    renderedCards.clear();
    if (!currentList.length) {
      renderedCount = 0;
      const hint =
        filters.status === "visited"
          ? "Mark a place as visited and it will show up here."
          : filters.status === "saved"
            ? "Save a place to keep it on this list."
            : "Try a different type, state or search.";
      grid.replaceChildren(el("li", { class: "empty" }, hint));
    } else {
      const shown = currentList.slice(0, filters.limit);
      renderedCount = shown.length;
      grid.replaceChildren(...shown.map(card));
    }
    updateMoreButton();
    drawScale();
  }

  function updateScaleMode() {
    shared = sameScaleOn && currentList.length ? sameScale(currentList) : null;
    updateCountText();
    const side = shared?.side || 0;
    for (const entry of renderedCards.values()) {
      updateThumbScale(entry.thumbSvg, entry.place, side);
    }
    drawScale();
  }

  function syncCardStates() {
    for (const [id, entry] of renderedCards) {
      const been = visited.has(id);
      const isSaved = saved.has(id);
      entry.li.classList.toggle("is-visited", been);
      if (entry.visitBtn.getAttribute("aria-pressed") !== String(been)) {
        entry.visitBtn.setAttribute("aria-pressed", String(been));
      }
      if (entry.saveBtn.getAttribute("aria-pressed") !== String(isSaved)) {
        entry.saveBtn.setAttribute("aria-pressed", String(isSaved));
      }
    }
  }

  // The grid's one scale bar, measured from a drawn thumb so it matches what is on screen.
  function drawScale() {
    if (!shared) {
      scaleHost.hidden = true;
      scaleHost.innerHTML = "";
      return;
    }
    const sample = grid.querySelector(".thumb");
    const px = sample ? sample.getBoundingClientRect().width : 0;
    scaleHost.hidden = !px;
    scaleHost.innerHTML = px ? gridScaleBar(shared.side, px) : "";
  }
  new ResizeObserver(() => {
    if (shared && isVisible()) drawScale();
  }).observe(grid);

  more.addEventListener("click", () => {
    filters.limit += PAGE;
    const next = currentList.slice(renderedCount, filters.limit);
    if (next.length) {
      renderedCount += next.length;
      grid.append(...next.map(card));
    }
    updateMoreButton();
  });

  function refresh() {
    dirty = false;
    renderPassport();
    renderControls();
    renderList();
  }

  onChange((reason) => {
    if (reason === "theme" || reason === "font") return;
    if (!isVisible()) {
      dirty = true;
      return;
    }
    renderPassport();
    if (filters.status === "all") syncCardStates();
    else renderList();
  });
  ctx.landsReady.then(() => {
    if (isVisible()) refresh();
    else dirty = true;
  });

  return {
    show() {
      if (dirty || !controlsBuilt) refresh();
      else if (shared) drawScale();
    },
  };
}
