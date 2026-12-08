import { apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

export function countEditor(row, host) {
  if (
    row.category !== "无人机目标计数" ||
    row.state !== "成功" ||
    (!U.role("SUPER") && U.who.id !== row.ownerId)
  )
    return;
  host.append(
    U.btn("人工校正计数", () => {
      let boxes = (row.details.correctedBoxes || row.details.boxes || []).map((b) =>
          b.slice(),
        ),
        corner = null;
      U.modal(
        "人工校正计数",
        renderTemplate("pages/identify/count-editor.html#count-editor", {
          assetId: row.assetId,
        }),
      );
      const el = document.querySelector("#modal"),
        photo = el.querySelector(".count-photo"),
        draw = () => {
          el.querySelector("output").textContent =
            "原始 " +
            row.details.count +
            " 个 · 人工 " +
            boxes.length +
            " 个" +
            (corner ? " · 请选择第二角" : "");
          el.querySelector("[data-boxes]").innerHTML = boxes
            .map((b) =>
              renderTemplate("pages/identify/count-editor.html#bounding-box", {
                left: b[0] * 100,
                top: b[1] * 100,
                width: b[2] * 100,
                height: b[3] * 100,
              }),
            )
            .join("");
        };
      draw();
      photo.onclick = (e) => {
        const r = photo.getBoundingClientRect(),
          p = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map((x) =>
            Math.min(1, Math.max(0, x)),
          );
        if (!corner) corner = p;
        else {
          const w = Math.abs(p[0] - corner[0]),
            h = Math.abs(p[1] - corner[1]);
          if (w > 0.002 && h > 0.002)
            boxes.push([Math.min(p[0], corner[0]), Math.min(p[1], corner[1]), w, h]);
          corner = null;
        }
        draw();
      };
      el.querySelector("[data-undo]").onclick = () => {
        if (corner) corner = null;
        else boxes.pop();
        draw();
      };
      el.querySelector("[data-clear]").onclick = () => {
        boxes = [];
        corner = null;
        draw();
      };
      el.querySelector("[data-save]").onclick = () =>
        U.safe(async () => {
          // 把校正后的 boxes、原记录 version 和 reason 交给 RecordController.act → Workflows.act 的 correct 分支。
          // 每个框是相对照片宽高的坐标，保存后刷新详情。
          await apiPost("/api/action/" + row.id + "/correct", {
            boxes,
            reason: el.querySelector("[data-reason]").value,
            version: row.version,
          });
          U.closeModal();
          U.refresh();
        });
    }),
  );
}
