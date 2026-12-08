import { apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { modal, closeModal, html, toast, go, safe } from "../../ui.js";
export async function saveZone(path, data) {
  try {
    // path 由 record-editor.js 根据新增或编辑生成。
    // RecordController.create/edit 把分区字段交给 Fieldwork.saveArea。成功返回的 id 打开分区详情。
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
          // 重叠响应里的 zones 用来显示冲突分区，
          // 用户确认后把服务端返回的 confirmation 原样作为 overlapConfirmation 重交。
          await saveZone(path, { ...data, overlapConfirmation: confirmation });
        } finally {
          confirm.disabled = false;
        }
      });
  }
}
