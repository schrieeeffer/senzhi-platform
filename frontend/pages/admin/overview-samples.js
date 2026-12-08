import { apiGet } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { html, item, nfmt, ref, refresh, route, role, url, who } from "../../ui.js";

import { table } from "../../components/record-table.js";

let mounted;

function filterKey({ page, size, ...filters }) {
  const query = new URLSearchParams(filters);
  query.sort();
  return query.toString();
}

function bars(rows) {
  const maximum = Math.max(1, ...rows.map((r) => r.images + r.sounds));
  return rows
    .map((r) =>
      renderTemplate("pages/admin/overview-samples.html#media-bar", {
        recordLink: item(r.id, r.title),
        imageWidth: (100 * r.images) / maximum,
        audioWidth: (100 * r.sounds) / maximum,
        totalSamples: nfmt(r.images + r.sounds),
      }),
    )
    .join("");
}

function draw(view, data, query) {
  view.bars.innerHTML = bars(data.rows);
  const sampleLink = (r, category, count) =>
    ref(url("list/sample", { ...query, page: 1, speciesId: r.id, category }), count);
  table(
    view.table,
    "species",
    data,
    [
      ["物种", (r) => item(r.id, r.title)],
      ["图像", (r) => sampleLink(r, "图像", r.images)],
      ["音频", (r) => sampleLink(r, "音频", r.sounds)],
    ],
    (page, size) => {
      const next = { ...query, page, size };
      const hash = url("overview", next);
      if (location.hash !== hash) history.pushState(null, "", hash);
      updateOverviewPage(next);
    },
    refresh,
    role("SUPER") ? { can: () => true } : null,
  );
}

export function mountOverviewSamples(data, query) {
  mounted = {
    owner: who.id,
    scope: filterKey(query),
    version: 0,
    table: document.querySelector("#statdetail"),
    bars: document.querySelector("#sample-bars"),
    feedback: document.querySelector("#sample-page-status"),
  };
  draw(mounted, data, query);
}

// 翻页及浏览器前进、后退复用原来的地图、筛选栏和滚动位置。
export function updateOverviewPage(query) {
  const view = mounted;
  if (!view?.table.isConnected || view.owner !== who.id || view.scope !== filterKey(query))
    return false;
  const version = ++view.version;
  const stillCurrent = () =>
    view.table.isConnected && version === view.version && route().path === "overview";
  view.table.setAttribute("aria-busy", "true");
  view.feedback.textContent = "正在读取样本明细…";
  // 把概览筛选条件及页码交给 AdminController.overviewSamples → Reports.overviewSamples。
  // draw 用 rows 更新样本条形图和明细，用 total 更新分页。
  apiGet("/api/overview/samples?" + new URLSearchParams(query))
    .then((data) => {
      if (!stillCurrent()) return;
      const control = ["next", "prev", "size"].find((key) =>
        document.activeElement?.matches("#statdetail [data-" + key + "]"),
      );
      draw(view, data, query);
      if (control) {
        const target =
          view.table.querySelector("[data-" + control + "]:enabled") ||
          view.table.querySelector("[data-size]");
        target?.focus({ preventScroll: true });
      }
      view.feedback.textContent = "";
    })
    .catch((error) => {
      if (!stillCurrent()) return;
      view.feedback.innerHTML = renderTemplate(
        "pages/admin/overview-samples.html#retry-page",
        {
          message: html(error.message),
        },
      );
      view.feedback.querySelector("button").onclick = () => updateOverviewPage(query);
    })
    .finally(() => {
      if (stillCurrent()) view.table.removeAttribute("aria-busy");
    });
  return true;
}
