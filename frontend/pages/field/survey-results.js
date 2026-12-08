import { apiGet } from "../../api.js";
import { table, clearSelectionNotice } from "../../components/record-table.js";
import { pageGo } from "../records/list-filters.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import {
  html as h,
  ref,
  nfmt as n,
  item,
  head,
  setRoot,
  go,
  refresh,
  names,
} from "../../ui.js";

export async function showFieldResults(filters, renderId) {
  const filter = { kindFilter: "task", ...filters };
  // areaId、zoneId、method、workerId、speciesId、日期和 kindFilter 交给 SurveyQueryController.results → Reports.fieldSummary。
  // rows 填成果表，counts 显示分类数量。
  const sourceUrl = "/api/field-results?" + new URLSearchParams(filter);
  const results = await apiGet(sourceUrl);
  // WorkspaceController.choices 返回 areas、zones 和 workers。fillForm 显示名称，筛选请求使用对应的 id。
  const choices = await U.choices();
  if (renderId !== U.epoch) return;
  setRoot(
    renderTemplate("pages/field/survey-results.html#results", {
      sourceUrl: h(sourceUrl),
      heading: head(
        "成果统计与导出",
        "按地域、执行方式、日期、作业人员和物种汇总任务成果。",
      ),
      csvDownload: ref(
        // 把当前筛选连同 kindFilter 交给 SurveyQueryController.export → Reports.export，浏览器把响应保存为 CSV。
        "/api/export.csv?" + new URLSearchParams(filter),
        "导出当前类型 CSV",
        "btn",
      ),
      allResultsCsvDownload: ref(
        // 沿用当前地域、人员和日期，清空 kindFilter 后交给同一导出接口，下载各关联类型的成果。
        "/api/export.csv?" + new URLSearchParams({ ...filter, kindFilter: "" }),
        "导出全部关联类型 CSV",
        "btn",
      ),
      names: h(names[filter.kindFilter]),
      counts: n(results.counts[filter.kindFilter]),
    }),
  );
  const form = document.querySelector("#exportFilters");
  U.fillForm(form, filter, {
    areaId: choices.areas,
    zoneId: choices.zones,
    workerId: choices.workers,
    kindFilter: ["task", "point", "observation", "sample", "flight", "track"].map((id) => ({
      id,
      title: names[id],
    })),
  });
  U.submit(form, (v) => {
    clearSelectionNotice(document.querySelector("#exportRows"));
    go("export", { ...v, page: 1 });
  });
  table(
    document.querySelector("#exportRows"),
    filter.kindFilter,
    results,
    [
      ["记录", (r) => item(r.id, r.title)],
      ["所属任务", (r) => item(r.tid, r.task)],
      ["方式", (r) => h(r.method)],
      ["执行人", (r) => h(r.worker)],
      ["状态", (r) => h(r.state)],
    ],
    (p, s) => pageGo("export", filter, p, s),
    refresh,
    { can: (row) => row.canRemove, verb: "移出" },
  );
}
