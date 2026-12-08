import { renderTemplate } from "../../templates.js";
import { apiPost } from "../../api.js";
import * as U from "../../ui.js";
import { toast, dialogForm, refresh, role } from "../../ui.js";

export function actionButton(button, record, fields, prepare) {
  const command = button.dataset.command;
  const label = button.textContent;
  button.onclick = () => U.safe(async () => {
    if (fields) {
      const leavesQueue =
        command === "reject" &&
        role("EXPERT") &&
        ["question", "review"].includes(record.kind);
      const form = dialogForm(
        label,
        renderTemplate(fields),
        async (v) => {
          // 把记录 id 和 command 放进路径，弹窗收集的理由、分派对象等放在 v。
          // RecordController.act → Workflows.act 按记录类型执行，随后刷新详情或返回队列。
          await apiPost("/api/action/" + record.id + "/" + command, v);
          toast("已" + label);
        },
        {},
        leavesQueue
          ? () =>
              U.replaceRoute("list/" + record.kind, {
                assigned: true,
                space: "work",
              })
          : refresh,
      );
      if (prepare) prepare(form);
      return;
    }
    // 无需填表的操作也提交 POST，正文为空对象。RecordController.act 从路径取 id、command，
    // Workflows.act 校验当前状态并执行。
    await apiPost("/api/action/" + record.id + "/" + command, {});
    toast("操作已保存");
    refresh();
  });
}

export const reason = "pages/records/record-actions.html#reason-fields";
