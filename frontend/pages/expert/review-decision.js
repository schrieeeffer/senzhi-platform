import { apiPost } from "../../api.js";
import { bindSpeciesSearch } from "../atlas/species-search.js";
import { reason } from "../records/action-button.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { dialogForm, refresh } from "../../ui.js";

export async function openReview(row, detail) {
  const counting = !!detail.countReview;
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
      v.assetId = (await apiPost("/api/upload", fd)).id;
    }
    await apiPost("/api/action/" + record.id + "/supplement", v);
    U.closeModal();
    refresh();
  });
}
