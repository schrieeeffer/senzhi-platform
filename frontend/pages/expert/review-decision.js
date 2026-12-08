import { apiPost } from "../../api.js";
import { bindSpeciesSearch } from "../atlas/species-search.js";
import { reason } from "../records/action-button.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { dialogForm, refresh } from "../../ui.js";

export async function openReview(row, detail) {
  const counting = !!detail.countReview;
  // 非计数复核从 WorkspaceController.choices 取 featured 作为物种候选，最后提交的是所选物种的 id。
  const species = counting ? [] : (await U.choices()).featured;
  const options = [
    ["", "请选择物种"],
    ...species.map((s) => [s.id, s.title + " · #" + s.id]),
  ];
  if (row.speciesId && !options.some(([id]) => id === row.speciesId))
    options.push([row.speciesId, (row.speciesName || "图鉴物种") + " · #" + row.speciesId]);
  const target = counting ? "reviewedCount" : "speciesId";
  const form = dialogForm(
    "提交专业答复",
    [
      ...reason,
      ["verdict", "结论", "select", ["确认", "暂不能确定"]],
      counting
        ? [target, "专家核定数量", "number"]
        : [target, "确认物种", "select", options],
    ],
    // 把 reason、verdict 以及 speciesId 或 reviewedCount 交给 RecordController.act → Workflows.act → ExpertCases.transition，
    // 由专家答复分支写回观察或核定数量。
    (v) => apiPost("/api/action/" + row.id + "/answer", v),
    { speciesId: row.speciesId },
  );
  const field = form.elements[target];
  if (counting) {
    field.min = "0";
    field.max = "100000";
    field.step = "1";
    const caption = document.createElement("small");
    caption.textContent =
      "机器计数 " +
      detail.countReview.count +
      " 个" +
      (detail.countReview.correctedCount == null
        ? ""
        : " · 人工校正 " + detail.countReview.correctedCount + " 个");
    field.parentElement.append(caption);
  } else {
    bindSpeciesSearch(field);
  }
  const change = () => {
    const confirmed = form.elements.verdict.value === "确认";
    field.parentElement.hidden = !confirmed;
    field.disabled = !confirmed;
    field.required = confirmed;
  };
  form.elements.verdict.onchange = change;
  change();
}

export async function supplement(record) {
  const d = U.modal(
    "补充材料",
    renderTemplate("pages/expert/review-decision.html#supplement-form"),
  );
  U.submit(d.querySelector("form"), async (v) => {
    const f = d.querySelector("input[type=file]").files[0];
    if (f) {
      const fd = new FormData();
      fd.append("file", f);
      // 有补充附件时，先把 file 交给 MediaController.upload。把返回的文件编号放进 v.assetId，
      // 与文字说明一同提交。
      v.assetId = (await apiPost("/api/upload", fd)).id;
    }
    // record.id 指定要补充的工单，
    // reason 和可选 assetId 交给 RecordController.act → Workflows.act → ExpertCases.transition 的 supplement 分支。
    // 刷新详情以读取补充记录。
    await apiPost("/api/action/" + record.id + "/supplement", v);
    U.closeModal();
    refresh();
  });
}
