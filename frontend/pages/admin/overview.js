import { apiGet } from "../../api.js";
import { clearSelectionNotice } from "../../components/record-table.js";
import { mountOverviewSamples } from "./overview-samples.js";
import { mapView } from "../field/map-controls.js";
import { statusOpts } from "../records/list-filters.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { html as h, ref, nfmt as n, setRoot, go, url, roles, role } from "../../ui.js";

export async function showOverview(filters, renderId) {
  // 筛选条件随 URL 交给 AdminController.overview → Reports.overview。totals 填统计卡，states 填任务分布，
  // 样本明细交给 overview-samples.js。
  const sourceUrl = "/api/overview?" + new URLSearchParams(filters);
  const overview = await apiGet(sourceUrl);
  // WorkspaceController.choices 提供可选单位和作业区。下拉框显示名称，查询概览时传 unitId 和 areaId。
  const choices = await U.choices();
  if (renderId !== U.epoch) return;
  const filterOptions = (rows, v) =>
    renderTemplate("pages/admin/overview.html#filter-options", {
      rows: rows
        .map((x) =>
          renderTemplate("pages/admin/overview.html#filter-option", {
            id: x.id,
            v: +v === x.id ? "selected" : "",
            title: h(x.title),
          }),
        )
        .join(""),
    });
  const palette = [
    "#9aa29d",
    "#b99c65",
    "#d2b27a",
    "#2f6fa3",
    "#709797",
    "#a87567",
    "#1f5c45",
    "#b3261e",
    "#c9cfcb",
    "#627383",
  ];
  // 任务阶段固定按完整流程列出，数量为 0 的阶段也显示
  overview.states = [
    ...statusOpts.task.map((label) => ({
      label,
      amount: overview.states.find((x) => x.label === label)?.amount || 0,
    })),
    ...overview.states.filter((x) => !statusOpts.task.includes(x.label)),
  ];
  const totals = overview.totals,
    progress = overview.states.find((x) => x.label === "进行中")?.amount || 0;
  const ringTotal = overview.states.reduce((sum, x) => sum + x.amount, 0);
  let cumulative = 0;
  const stops = overview.states
    .map((x, i) => {
      const start = cumulative;
      cumulative += (x.amount * 100) / (ringTotal || 1);
      return palette[i % palette.length] + " " + start + "% " + cumulative + "%";
    })
    .join(",");
  const scope = [
    choices.units.find((v) => v.id === +filters.unitId)?.title ||
      (U.role("SUPER") ? "全部单位" : "本单位"),
    choices.areas.find((v) => v.id === +filters.areaId)?.title || "全部作业区",
    filters.groupName || "全部物种",
    [filters.since, filters.until].filter(Boolean).join(" 至 ") || "全部日期",
  ];
  const groupLabel = overview.groups.map((x) => h(x.label) + " " + n(x.amount)).join(" / ");
  const metric = (label, value, context) =>
    renderTemplate("pages/admin/overview.html#metric", { label, value, context });
  setRoot(
    renderTemplate("pages/admin/overview.html#overview", {
      sourceUrl: h(sourceUrl),
      gridIcon: U.icon("grid"),
      roles: h(roles[U.who.role]),
      scope: scope.map(h).join(" / "),
      auditLink: role("SUPER") ? ref("#audit", "统计与日志", "btn") : "",
      unitOptions: filterOptions(choices.units, filters.unitId),
      areaOptions: filterOptions(choices.areas, filters.areaId),
      speciesCategories: ["动物", "植物"]
        .map((x) =>
          renderTemplate("pages/admin/overview.html#species-category-option", {
            groupName: filters.groupName === x ? "selected" : "",
            x,
          }),
        )
        .join(""),
      since: h(filters.since),
      until: h(filters.until),
      resetLink: ref("#overview", "重置"),
      speciesMetric: metric("物种总数", n(totals.species), groupLabel || "当前范围无物种"),
      samplesMetric: metric(
        "样本总数",
        n(totals.sample),
        "图像 " + n(totals.images) + " / 音频 " + n(totals.sounds),
      ),
      taskMetric: metric("调查任务", n(totals.task), "进行中 " + n(progress)),
      areaMetric: metric(
        "作业区",
        n(totals.areas),
        "分区 " + n(totals.zone) + " / 计划点 " + n(totals.point),
      ),
      observationMetric: metric(
        "观察记录",
        n(totals.observation),
        "已通过 " + n(totals.approved),
      ),
      accountMetric: metric(
        "单位 / 用户",
        n(totals.units) + " / " + n(totals.users),
        "统计时间 " + h(U.date(overview.time)),
      ),
      ringTotal,
      stops: stops ? "conic-gradient(" + stops + ")" : "#dde6dc",
      formattedTaskTotal: n(ringTotal),
      states:
        overview.states
          .map((x, i) =>
            renderTemplate("pages/admin/overview.html#state-legend", {
              emptyClass: x.amount ? "" : ' class="zero"',
              color: palette[i % palette.length],
              label: h(x.label),
              count: n(x.amount),
            }),
          )
          .join("") || "当前范围暂无任务",
      unidentifiedSamplesLink: ref(
        url("list/sample", { ...filters, unknown: true }),
        "待鉴定样本 " + n(overview.unknown),
      ),
      surveyExportLink: ref(
        // 点击链接时，浏览器把当前筛选交给 SurveyQueryController.export → Reports.export，
        // 直接下载返回的调查 CSV。
        "/api/export.csv?" + new URLSearchParams(filters),
        "导出调查成果 CSV",
      ),
      routes: n(totals.routes),
      posts: n(totals.posts),
      questions: n(totals.questions),
      pending: n(totals.pending),
    }),
  );
  const toggle = document.querySelector("#show-overview-filters"),
    filterPanel = document.querySelector(".overview-filters");
  function setFilters(open) {
    filterPanel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.onclick = () => setFilters(filterPanel.hidden);
  setFilters(
    ["unitId", "areaId", "since", "until", "groupName"].some((k) => Boolean(filters[k])),
  );
  U.submit(document.querySelector("#overviewfilter"), (v) => {
    clearSelectionNotice(document.querySelector("#statdetail"));
    go("overview", v);
  });
  mapView(document.querySelector("#overviewmap"), {
    areas: overview.areas.map((a) => ({
      geometry: a.geometry,
      name: a.title,
      pick: () => go("overview", { ...filters, areaId: a.id, page: 1 }),
    })),
    points: [
      ...overview.areas.map((a) => ({
        xy: [a.lng, a.lat],
        label: a.title + " · " + a.observations + " 条观察",
        pick: () => go("overview", { ...filters, areaId: a.id, page: 1 }),
      })),
      ...(overview.positions || []).map((pos) => ({
        xy: [pos.longitude, pos.latitude],
        label: (pos.species || "待鉴定") + " · " + pos.source,
        color: "#ae6230",
        pick: () => go("item/" + pos.id),
      })),
    ],
  });
  mountOverviewSamples(overview, filters);
}
