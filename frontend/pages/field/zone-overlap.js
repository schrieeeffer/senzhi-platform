import { apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { modal, closeModal, html, toast, go, safe } from "../../ui.js";
export async function saveZone(path, data) {
  try {
    const row = await apiPost(path, data);
    closeModal();
    toast("分区已保存");
    go("item/" + row.id);
  } catch (error) {
    if (error.details?.code !== "zone_overlap") throw error;
    const { zones, confirmation } = error.details;
    const dialog = modal(
      "确认分区重叠",
      renderTemplate("pages/field/zone-overlap.html#overlap-confirmation", {
        zones: zones
          .map((s) =>
            renderTemplate("pages/field/zone-overlap.html#overlapping-zone", {
              s: html(s),
            }),
          )
          .join(""),
      }),
    );
    dialog.querySelector("[data-back]").onclick = closeModal;
    const confirm = dialog.querySelector("[data-confirm]");
    confirm.onclick = () =>
      safe(async () => {
        confirm.disabled = true;
        try {
          await saveZone(path, { ...data, overlapConfirmation: confirmation });
        } finally {
          confirm.disabled = false;
        }
      });
  }
}
