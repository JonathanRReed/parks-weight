import { $, el, fmt, icon, areaText, km2Of } from "./util.js";
import { kindPlural, kindTotal, ordered, placeLine } from "./data.js";
import { comparisonPlate, fitBox, scatterNote, shapeD, updateComparisonPlate } from "./plate.js";
import { printScene, seal } from "./illustration.js";
import { dismissHint, hintSeen, onChange, toggleVisited, visited } from "./store.js";

const MAX_ICONS = 60;
const MAX_DRAWN_RATIO = 600;

const ratioText = (ratio) => (ratio >= 10 ? fmt(Math.round(ratio)) : fmt(ratio, 1));

function rankLine(place) {
  if (!place.rank) return "";
  return `#${fmt(place.rank)} of ${fmt(kindTotal(place.kind))} ${kindPlural(place.kind).toLowerCase()}`;
}

function waffle(small, ratio) {
  let unit = 1;
  for (let power = 1; ratio / unit > MAX_ICONS; power *= 10) {
    unit = [1, 2, 5].map((m) => m * power).find((u) => ratio / u <= MAX_ICONS) ?? 10 * power;
  }
  const total = ratio / unit;
  const full = Math.floor(total);
  const frac = total - full;
  const box = fitBox(small, 1.06);
  const [bx, by, bs] = box.split(" ").map(Number);
  const icons = [];
  for (let i = 0; i < full; i++) {
    icons.push(el("svg", { viewBox: box, "aria-hidden": "true" }, el("use", { href: "#waffle-shape" })));
  }
  if (frac >= 0.05) {
    const clipId = "waffle-clip";
    icons.push(
      el(
        "svg",
        { viewBox: box, "aria-hidden": "true" },
        el("clipPath", { id: clipId }, el("rect", { x: bx, y: by, width: bs * frac, height: bs })),
        el("use", { href: "#waffle-shape", "clip-path": `url(#${clipId})` }),
      ),
    );
  }
  return { icons, unit };
}

export function initCompare(ctx) {
  const plate = $("#plate");
  const captions = $("#captions");
  const fit = $("#fit");
  const hint = $("#hint");
  const scale = $("#plateScale");
  const beside = $("#beside");
  const overlay = $("#overlay");
  let stacked = false;
  let lastPair = [];
  let lastSize = "";

  function arrange(next) {
    stacked = next;
    beside.setAttribute("aria-pressed", String(!stacked));
    overlay.setAttribute("aria-pressed", String(stacked));
    drawPlate();
  }
  beside.addEventListener("click", () => arrange(false));
  overlay.addEventListener("click", () => arrange(true));
  $("#pairArt").addEventListener("click", () => ctx.openArt("pair"));

  $("#shuffle").addEventListener("click", () => ctx.shuffle());
  const shareLabel = $("#shareLabel");
  let shareTimer;
  const flash = (text) => {
    shareLabel.textContent = text;
    clearTimeout(shareTimer);
    shareTimer = setTimeout(() => (shareLabel.textContent = "Share"), 1800);
  };
  $("#share").addEventListener("click", async () => {
    const pair = ctx.getPair();
    if (!pair) return;
    const [big, small] = ordered(...pair);
    const url = `${location.origin}${location.pathname}#/compare/${encodeURIComponent(big.id)}/${encodeURIComponent(small.id)}`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: `${big.name} and ${small.name} at the same scale`, url });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash("Link copied");
    } catch {
      flash("Copy it from the address bar");
    }
  });
  plate.addEventListener("click", (event) => {
    const role = event.target.closest("[data-role]")?.dataset.role;
    const pair = ctx.getPair();
    if (role && pair) ctx.openPlace(ordered(...pair)[role === "big" ? 0 : 1]);
  });
  $("#hintClose").addEventListener("click", () => {
    dismissHint();
    hint.hidden = true;
  });
  hint.hidden = hintSeen();

  new ResizeObserver(drawPlate).observe(plate);
  onChange((reason) => {
    if (reason && reason !== "visited") return;
    captions.querySelectorAll(".stamp").forEach((button, i) => {
      const been = visited.has(lastPair[i].id);
      button.setAttribute("aria-pressed", String(been));
      button.lastChild.textContent = been ? "Been here" : "Mark visited";
    });
  });

  function caption(place, role) {
    const { id, name } = place;
    const been = visited.has(id);
    const badge = el("span", { "aria-hidden": "true" });
    badge.innerHTML = seal(place);
    const size = name.length > 25 ? "long" : name.length > 12 ? "medium" : "short";
    return el(
      "article",
      { class: "caption", "data-side": role },
      el(
        "div",
        { class: "caption-heading" },
        badge,
        el("h2", { class: size, "aria-labelledby": `place-${role}` }, el("button", {
          type: "button", class: "name-btn", "aria-label": `Change ${name}`, "aria-haspopup": "dialog",
          onclick: () => ctx.openChooser(place),
        }, el("span", { id: `place-${role}` }, name), icon("down"))),
        el("p", { class: "caption-meta" }, placeLine(place)),
      ),
      el(
        "div",
        { class: "caption-body" },
        el("p", { class: "caption-stat" }, `${areaText(place.acres)} acres`, el("span", {}, `${areaText(km2Of(place))} km²`)),
        rankLine(place) ? el("p", { class: "caption-rank" }, rankLine(place)) : null,
        el(
          "div",
          { class: "caption-actions" },
          el("button", { type: "button", class: "text-btn", "aria-label": `Details for ${name}`, onclick: () => ctx.openPlace(place) }, "Details"),
          el(
            "button",
            { type: "button", class: "stamp", "aria-pressed": String(been), "aria-labelledby": `stamp-${role} place-${role}`, onclick: () => toggleVisited(id) },
            icon("check"),
            el("span", { id: `stamp-${role}` }, been ? "Been here" : "Mark visited"),
          ),
        ),
      ),
    );
  }

  function drawPlate() {
    const width = plate.clientWidth;
    const height = plate.clientHeight;
    if (!lastPair.length || width < 80 || height < 80) return;
    const size = `${width}:${height}:${stacked}`;
    if (lastSize === size) return;
    lastSize = size;
    if (updateComparisonPlate(plate, scale, lastPair[0], lastPair[1], width, height, stacked)) return;
    const result = comparisonPlate(...lastPair, width, height, stacked, printScene);
    plate.innerHTML = result.drawing;
    scale.innerHTML = result.scale;
  }

  function draw() {
    const pair = ctx.getPair();
    if (!pair) return;
    const [big, small] = ordered(...pair);
    if (big === lastPair[0] && small === lastPair[1]) return drawPlate();
    const replacing = captions.contains(document.activeElement);
    const nextSide = lastPair.includes(big) ? "small" : "big";
    lastPair = [big, small];
    lastSize = "";
    captions.replaceChildren(caption(big, "big"), caption(small, "small"));
    if (replacing) captions.querySelector(`[data-side="${nextSide}"] .name-btn`).focus({ preventScroll: true });
    const noteText = [big, small].map(scatterNote).filter(Boolean).join(" ");
    const note = () => (noteText ? el("p", { class: "fit-note" }, noteText) : "");

    const ratio = big.acres / small.acres;
    if (ratio < 1.05) {
      fit.replaceChildren(el("p", { class: "fit-line" }, `${big.name} and ${small.name} are about the same size.`), note());
    } else {
      const ratioEl = el("p", { class: ratio >= 1000 ? "fit-ratio many" : "fit-ratio" }, el("strong", {}, `${ratioText(ratio)}×`));
      const line = `${big.name} is ${ratioText(ratio)} times the size of ${small.name}.`;
      if (ratio > MAX_DRAWN_RATIO) {
        fit.replaceChildren(ratioEl, el("p", { class: "fit-line" }, line), note());
      } else {
        $("#waffle-shape").setAttribute("d", shapeD(small));
        const { icons, unit } = waffle(small, ratio);
        fit.replaceChildren(
          ratioEl,
          el("div", { class: "waffle", role: "img", "aria-label": `${ratioText(ratio)} copies of ${small.name}` }, ...icons),
          el("p", { class: "fit-line" }, line, unit > 1 ? el("span", { class: "fit-unit" }, ` Each shape stands for ${fmt(unit)}.`) : null),
          note(),
        );
      }
    }
    drawPlate();
  }

  return { draw };
}
