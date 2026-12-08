import { apiGet } from "../../api.js";
import { renderTemplate, templateElement } from "../../templates.js";
import * as U from "../../ui.js";
import { nfmt as n, go } from "../../ui.js";

export function treeShell(content) {
  return renderTemplate("pages/atlas/taxonomy-tree.html#taxonomy-sidebar", {
    searchIcon: U.icon("search"),
    treeIcon: U.icon("tree"),
    content,
  });
}

export async function tree(selectedTaxonId, scope) {
  const box = document.querySelector("#taxonomy");
  if (!box) return;
  const nodes = box.querySelector("#nodes");
  let stored = [];
  try {
    stored = JSON.parse(sessionStorage.getItem("senzhi-tree") || "[]");
  } catch (e) {}
  const open = new Set(stored.slice(-95));
  const path = selectedTaxonId
    // 把选中的节点编号交给 AtlasController.path。Directory.path 返回祖先节点，
    // 本页据此展开通往所选位置的树枝。
    ? await apiGet("/api/directory/" + selectedTaxonId + "/path")
    : [];
  path.slice(0, -1).forEach((n) => open.add(n.id));
  box.querySelector("[data-close-tree]").onclick = () => box.classList.remove("open");
  document.querySelector("#opentree").onclick = () => {
    box.classList.add("open");
    restoreScroll();
  };
  const save = () =>
    sessionStorage.setItem("senzhi-tree", JSON.stringify(Array.from(open).slice(-95)));
  let pages = {},
    scroll = 0;
  try {
    pages =
      history.state?.atlasPages ||
      JSON.parse(sessionStorage.getItem("senzhi-tree-pages") || "{}");
    scroll =
      history.state?.atlasScroll ??
      (Number(sessionStorage.getItem("senzhi-tree-scroll")) || 0);
  } catch {}
  box.addEventListener(
    "scroll",
    () => sessionStorage.setItem("senzhi-tree-scroll", String(box.scrollTop)),
    { passive: true },
  );
  const rememberLeaf = (id) => {
    if (location.hash.split("?")[0] !== "#atlas") return;
    history.replaceState(
      {
        ...history.state,
        atlasPick: id,
        atlasPages: { ...pages },
        atlasScroll: box.scrollTop,
      },
      "",
    );
  };
  document.querySelector("#specieslist")?.addEventListener("click", (e) => {
    const a = e.target.closest("a[href^='#item/']");
    if (a) rememberLeaf(Number(a.hash.split("/")[1].split("?")[0]));
  });
  async function load(parent, container, requested, query = "") {
    const intended =
      requested == null && !query
        ? path.find((v) => (v.parent || null) === (parent || null))
        : null;
    const key = String(parent || 0);
    // parent 指定要展开的父节点，q 用于搜名称，page 和 size 指定页。
    // AtlasController.tree → Directory.tree 返回 rows 和 total，用于绘制下级节点及翻页。
    const response = await apiGet(
      "/api/directory?" +
        new URLSearchParams({
          ...(parent ? { parent } : {}),
          page: requested ?? pages[key] ?? 1,
          size: 40,
          ...(intended ? { focus: intended.id } : {}),
          ...(query ? { q: query } : {}),
        }),
    );
    if (!container.isConnected) return;
    const p = response.page;
    if (!query) {
      pages[key] = p;
      sessionStorage.setItem("senzhi-tree-pages", JSON.stringify(pages));
    }
    container.textContent = "";
    for (const x of response.rows) {
      const group = templateElement("pages/atlas/taxonomy-tree.html#branch");
      const row = group.querySelector(".treeRow");
      const kids = group.querySelector(".treeKids");
      row.classList.toggle("selected", selectedTaxonId === x.id);
      container.append(group);
      const isSpecies = x.rank === "种";
      const toggle = row.querySelector("[data-toggle]");
      toggle.textContent = isSpecies ? "·" : open.has(x.id) ? "−" : "+";
      toggle.onclick = () => U.safe(async () => {
        if (isSpecies) {
          rememberLeaf(x.id);
          return go("item/" + x.id, scope);
        }
        if (open.has(x.id)) {
          open.delete(x.id);
          kids.innerHTML = "";
          toggle.textContent = "+";
          toggle.setAttribute("aria-expanded", "false");
        } else {
          open.add(x.id);
          toggle.textContent = "−";
          toggle.setAttribute("aria-expanded", "true");
          await load(x.id, kids);
        }
        save();
      });
      toggle.setAttribute(
        "aria-label",
        (isSpecies ? "查看物种 " : "展开或折叠 ") + x.label,
      );
      if (!isSpecies) toggle.setAttribute("aria-expanded", String(open.has(x.id)));
      if (selectedTaxonId === x.id) row.setAttribute("aria-current", "true");
      const label = row.querySelector(".nodeName");
      label.textContent = (x.label === x.latin ? "学名 " : "") + x.label + (isSpecies ? "" : " · " + n(x.amount));
      label.onclick = () => U.safe(() => {
        save();
        if (isSpecies) rememberLeaf(x.id);
        go(isSpecies ? "item/" + x.id : "atlas", isSpecies ? scope : { ...scope, taxonId: x.id });
      });
      label.title = x.rank + " · " + x.latin;
      if (!isSpecies && open.has(x.id) && !query) await load(x.id, kids);
    }
    if (response.total === 0)
      container.innerHTML = renderTemplate("pages/atlas/taxonomy-tree.html#empty-branch");
    if (response.total > response.size) {
      const pg = templateElement("pages/atlas/taxonomy-tree.html#branch-pages");
      const prev = pg.querySelector("[data-prev]"), next = pg.querySelector("[data-next]");
      prev.hidden = p <= 1;
      next.hidden = p * response.size >= response.total;
      pg.querySelector("span").textContent = p + "/" + Math.ceil(response.total / response.size);
      prev.onclick = () => U.safe(() => load(parent, container, p - 1, query));
      next.onclick = () => U.safe(() => load(parent, container, p + 1, query));
      container.append(pg);
    }
  }
  U.submit(box.querySelector("form"), (v) => load(null, nodes, 1, v.q));
  await load(null, nodes);
  restoreScroll();
  function restoreScroll() {
    box.scrollTop = scroll;
    const current = nodes.querySelector('[aria-current="true"]');
    if (current) {
      const b = box.getBoundingClientRect(),
        r = current.getBoundingClientRect();
      if (r.top < b.top || r.bottom > b.bottom)
        box.scrollTop += r.top - b.top - box.clientHeight / 2;
    }
  }
}
