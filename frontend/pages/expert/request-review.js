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
    const review = await apiPost("/api/identify/" + row.id + "/review", v);
    U.closeModal();
    U.go("item/" + review.id);
  });
}
