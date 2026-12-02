import { $, debounce, el, fmt, icon, areaText } from "./util.js";
import { KINDS, allStates, kindTotal, landsLoaded, placeLine, places } from "./data.js";
import { gridScaleBar, sameScale, thumb } from "./plate.js";
import { onChange, saved, toggleSaved, toggleVisited, visited } from "./store.js";

const PAGE = 48;

const STATUS = [
  { id: "all", label: "Everything" },
  { id: "visited", label: "Been there" },
  { id: "saved", label: "Saved" },
  { id: "todo", label: "Not yet" },
];

const SORTS = {
  large: { label: "Largest first", fn: (a, b) => b.acres - a.acres },
  small: { label: "Smallest first", fn: (a, b) => a.acres - b.acres },
  name: { label: "A to Z", fn: (a, b) => a.name.localeCompare(b.name) },
};

const filters = { kind: "all", status: "all", state: "", q: "", sort: "large", limit: PAGE };

// "Same scale" lives in memory only, off on every visit. When on, `shared` holds the one scale
// for the whole filtered list, so loading more cards never changes it.
let sameScaleOn = false;
let shared = null;

function matches(p) {
  if (filters.kind !== "all" && p.kind !== filters.kind) return false;
  if (filters.state && !p.states.includes(filters.state)) return false;
  if (filters.status === "visited" && !visited.has(p.id)) return false;
  if (filters.status === "saved" && !saved.has(p.id)) return false;
  if (filters.status === "todo" && visited.has(p.id)) return false;
  if (filters.q) {
    const hay = `${p.name} ${p.states.join(" ")}`.toLowerCase();
    return filters.q.split(/\s+/).every((t) => hay.includes(t));
  }
  return true;
}

export function initGuide(ctx) {
  const passport = $("#passport");
  const controls = $("#guideControls");
  const grid = $("#guideGrid");
  const count = $("#guideCount");
  const more = $("#guideMore");
  const scaleHost = $("#guideScale");

  function renderPassport() {
    passport.replaceChildren(
      ...KINDS.map((k) => {
        const total = kindTotal(k.id);
        const seen = places.filter((p) => p.kind === k.id && visited.has(p.id)).length;
        return el(
          "div",
          { class: "stat" },
          el("span", { class: "stat-name" }, k.label),
          el("span", { class: "stat-count" }, total ? `${fmt(seen)} of ${fmt(total)}` : "Loading…"),
          el("span", { class: "meter", style: `--kind:var(--k-${k.id});--fill:${total ? (seen / total) * 100 : 0}%`, "aria-hidden": "true" }),
        );
      }),
    );
  }

  // `key` names the control so focus can move to its replacement when the controls are rebuilt.
  function chip(label, pressed, onclick, key) {
    return el("button", { type: "button", class: "chip", "aria-pressed": String(pressed), "data-focus": key, onclick }, label);
  }

  function renderControls() {
    const rerun = () => {
      filters.limit = PAGE;
      renderControls();
      renderList();
    };
    const stateSelect = el(
      "select",
      {
        "aria-label": "State",
        "data-focus": "state",
        onchange: (e) => {
          filters.state = e.target.value;
          rerun();
        },
      },
      el("option", { value: "" }, "All states"),
      ...allStates(filters.kind).map((s) => el("option", { value: s, selected: s === filters.state }, s)),
    );
    const sortSelect = el(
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
    const search = el("input", {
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
    // Rebuilding detaches the focused control (a chip pressed from the keyboard, or anything when the
    // land data arrives), so note which one it was first and focus its replacement after.
    const active = document.activeElement;
    const hadFocus = active && controls.contains(active) ? active.dataset.focus : null;
    controls.replaceChildren(
      el("label", { class: "search" }, icon("search"), search),
      el(
        "div",
        { class: "chips", role: "group", "aria-label": "Type" },
        chip("All types", filters.kind === "all", () => ((filters.kind = "all"), rerun()), "kind:all"),
        ...KINDS.map((k) => chip(k.label, filters.kind === k.id, () => ((filters.kind = k.id), rerun()), `kind:${k.id}`)),
      ),
      el(
        "div",
        { class: "map-row" },
        el("div", { class: "chips", role: "group", "aria-label": "Status" }, ...STATUS.map((s) => chip(s.label, filters.status === s.id, () => ((filters.status = s.id), rerun()), `status:${s.id}`))),
        el("label", { class: "select" }, stateSelect),
        el("label", { class: "select" }, sortSelect),
        el(
          "button",
          {
            type: "button",
            class: "chip",
            "aria-pressed": String(sameScaleOn),
            "data-focus": "same-scale",
            // Flip this button in place so keyboard focus stays on it.
            onclick: (e) => {
              sameScaleOn = !sameScaleOn;
              e.currentTarget.setAttribute("aria-pressed", String(sameScaleOn));
              renderList();
            },
          },
          "Same scale",
        ),
      ),
    );
    const next = hadFocus && controls.querySelector(`[data-focus="${hadFocus}"]`);
    if (next) {
      next.focus({ preventScroll: true });
      if (next === search) search.setSelectionRange(search.value.length, search.value.length);
    }
  }

  function card(p) {
    const been = visited.has(p.id);
    const isSaved = saved.has(p.id);
    return el(
      "li",
      { class: `card${been ? " is-visited" : ""}` },
      el(
        "button",
        { type: "button", class: "card-main", onclick: () => ctx.openPlace(p) },
        el("span", { class: "card-plate" }, thumb(p, shared?.side)),
        el("span", { class: "card-name" }, p.name),
        el("span", { class: "card-meta" }, placeLine(p)),
        el("span", { class: "card-acres" }, `${areaText(p.acres)} acres`),
      ),
      el(
        "div",
        { class: "card-actions" },
        el("button", { type: "button", class: "mini", "aria-pressed": String(been), "aria-label": `${p.name}: been here`, title: "Been here", onclick: () => toggleVisited(p.id) }, icon("check")),
        el("button", { type: "button", class: "mini", "aria-pressed": String(isSaved), "aria-label": `${p.name}: save`, title: "Save", onclick: () => toggleSaved(p.id) }, icon("bookmark")),
      ),
    );
  }

  function renderList() {
    const list = places.filter(matches).sort(SORTS[filters.sort].fn);
    const shown = list.slice(0, filters.limit);
    shared = sameScaleOn && list.length ? sameScale(list) : null;
    const specks = shared && list.length > 1 && shared.specks > list.length / 2 ? " Most are too small to see at this scale." : "";
    const note = landsLoaded() ? "" : " Still loading monuments, forests and state parks.";
    count.textContent = list.length
      ? `${fmt(list.length)} ${list.length === 1 ? "place" : "places"}.${specks}${note}`
      : `Nothing matches.${note}`;
    if (!list.length) {
      const hint =
        filters.status === "visited"
          ? "Mark a place as visited and it will show up here."
          : filters.status === "saved"
            ? "Save a place to keep it on this list."
            : "Try a different type, state or search.";
      grid.replaceChildren(el("li", { class: "empty" }, hint));
    } else {
      grid.replaceChildren(...shown.map(card));
    }
    more.hidden = list.length <= shown.length;
    more.textContent = `Show ${Math.min(PAGE, list.length - shown.length)} more`;
    drawScale();
  }

  // The grid's one scale bar, measured from a drawn thumb so it matches what is on screen.
  function drawScale() {
    const sample = shared && grid.querySelector(".thumb");
    const px = sample ? sample.getBoundingClientRect().width : 0;
    scaleHost.hidden = !px;
    scaleHost.innerHTML = px ? gridScaleBar(shared.side, px) : "";
  }
  new ResizeObserver(drawScale).observe(grid);

  more.addEventListener("click", () => {
    filters.limit += PAGE;
    renderList();
  });

  function refresh() {
    renderPassport();
    renderControls();
    renderList();
  }

  onChange(() => {
    renderPassport();
    renderList();
  });
  ctx.landsReady.then(refresh);

  return { show: refresh };
}
