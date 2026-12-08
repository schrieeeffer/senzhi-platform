import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

export function batchResults(form, rows) {
  const out = form.querySelector("[data-batch]");
  out.hidden = false;
  out.innerHTML = renderTemplate("pages/identify/batch-results.html#batch-summary", {
    rows: rows
      .map((r) =>
        renderTemplate("pages/identify/batch-results.html#batch-row", {
          item: U.item(r.id, "#" + r.id + " " + r.category),
          state: U.html(r.state),
        }),
      )
      .join(""),
  });
}
