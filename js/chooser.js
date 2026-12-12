import { $, el, fmt, areaText } from "./util.js";
import { KINDS, bySizeDesc, landsLoaded, placeLine, searchMeta } from "./data.js";
import { thumb } from "./plate.js";

const RESULT_LIMIT = 60;

export function initChooser(ctx) {
  const dialog = $("#chooser");
  const input = $("#chooserSearch");
  const chips = $("#chooserKinds");
  const list = $("#chooserList");
  const title = $("#chooserTitle");
  let replacing = null;
  let kind = "all";
  let pending = true;

  let chipsBuilt = false;

  function syncChips() {
    if (!chipsBuilt) {
      chipsBuilt = true;
      chips.replaceChildren(
        ...[{ id: "all", label: "All" }, ...KINDS].map((k) =>
          el(
            "button",
            {
              type: "button",
              class: "chip",
              "data-kind": k.id,
              "aria-pressed": String(kind === k.id),
              onclick: (event) => {
                kind = k.id;
                for (const button of chips.children) button.setAttribute("aria-pressed", String(button === event.currentTarget));
                renderList();
              },
            },
            k.label,
          ),
        ),
      );
      return;
    }
    for (const button of chips.children) {
      button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
    }
  }

  function renderList() {
    const tokens = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const pair = ctx.getPair() || [replacing];
    const skipA = pair[0];
    const skipB = pair[1];
    const ordered = bySizeDesc();
    let total = 0;
    let shown;
    if (!tokens.length) {
      shown = [];
      for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        if ((kind !== "all" && p.kind !== kind) || p === skipA || p === skipB) continue;
        total++;
        if (shown.length < RESULT_LIMIT) shown.push(p);
      }
    } else {
      const first = tokens[0];
      const wordFirst = ` ${first}`;
      const t3 = [];
      const t2 = [];
      const t1 = [];
      for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        if ((kind !== "all" && p.kind !== kind) || p === skipA || p === skipB) continue;
        const meta = searchMeta(p);
        let ok = true;
        for (let j = 0; j < tokens.length; j++) {
          if (!meta.chooser.includes(tokens[j])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        total++;
        if (meta.name.startsWith(first)) {
          if (t3.length < RESULT_LIMIT) t3.push(p);
        } else if (meta.name.includes(wordFirst)) {
          if (t3.length + t2.length < RESULT_LIMIT) t2.push(p);
        } else if (t3.length + t2.length + t1.length < RESULT_LIMIT) {
          t1.push(p);
        }
      }
      shown = t3.concat(t2, t1).slice(0, RESULT_LIMIT);
    }
    const rows = shown.map((p) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", class: "row", onclick: () => pick(p) },
          el("span", { class: "row-thumb" }, thumb(p)),
          el("span", { class: "row-text" }, el("b", {}, p.name), el("small", {}, placeLine(p)), el("small", {}, `${areaText(p.acres)} acres`)),
        ),
      ),
    );
    const notes = [];
    if (!landsLoaded()) {
      notes.push(el("li", { class: "list-note" }, pending ? "Loading monuments, forests and state parks…" : "Only national parks loaded."));
    }
    if (!rows.length) notes.push(el("li", { class: "list-note" }, "No match. Try a shorter name or another type."));
    if (total > RESULT_LIMIT) {
      notes.push(el("li", { class: "list-note" }, `Showing ${RESULT_LIMIT} of ${fmt(total)}. Type to narrow it down.`));
    }
    list.replaceChildren(...rows, ...notes);
  }

  function pick(place) {
    dialog.close();
    ctx.replace(replacing, place);
  }

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  $("#chooserClose").addEventListener("click", () => dialog.close());
  input.addEventListener("input", renderList);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && input.value.trim()) {
      event.preventDefault();
      list.querySelector(".row")?.click();
    }
  });
  ctx.landsReady.then(() => {
    pending = false;
    if (dialog.open) renderList();
  });

  return {
    open(place) {
      replacing = place;
      kind = "all";
      input.value = "";
      title.textContent = `Replace ${place.name}`;
      syncChips();
      renderList();
      dialog.showModal();
      list.scrollTop = 0;
      input.focus();
    },
  };
}
