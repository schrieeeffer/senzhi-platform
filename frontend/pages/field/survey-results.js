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
  const sourceUrl = "/api/field-results?" + new URLSearchParams(filter);
  const results = await apiGet(sourceUrl);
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
        "/api/export.csv?" + new URLSearchParams(filter),
        "导出当前类型 CSV",
        "btn",
      ),
      allResultsCsvDownload: ref(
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
