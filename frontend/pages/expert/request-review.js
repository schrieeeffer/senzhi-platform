import { apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

export function requestReview(row, experts) {
  const dialog = U.modal(
    "请专家复核",
    renderTemplate("pages/expert/request-review.html#review-form"),
  );
  const form = dialog.querySelector("form");
  U.fillForm(
    form,
    { date: new Date().toLocaleDateString("sv-SE"), quantity: 1 },
    { assigneeId: experts },
  );
  U.submit(form, async (v) => {
    // 路径用识别记录 row.id。
    // 日期、生境、数量、地点、说明和 assigneeId 交给 ExpertReviewController.reviewResult → Workflows.reviewResult。
    // 返回的 review.id 打开复核单。
    const review = await apiPost("/api/identify/" + row.id + "/review", v);
    U.closeModal();
    U.go("item/" + review.id);
  });
}
