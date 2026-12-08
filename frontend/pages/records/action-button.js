import { apiPost } from "../../api.js";
import * as U from "../../ui.js";
import { btn, toast, dialogForm, refresh, role } from "../../ui.js";

export function actionButton(target, record, command, label, defs = [], defaults = {}) {
  target.append(
    btn(label, async () => {
      if (defs.length) {
        const leavesQueue =
          command === "reject" &&
          role("EXPERT") &&
          ["question", "review"].includes(record.kind);
        dialogForm(
          label,
          defs,
          async (v) => {
            await apiPost("/api/action/" + record.id + "/" + command, v);
            toast("已" + label);
          },
          defaults,
          leavesQueue
            ? () =>
                U.replaceRoute("list/" + record.kind, {
                  assigned: true,
                  space: "work",
                })
            : refresh,
        );
        return;
      }
      await apiPost("/api/action/" + record.id + "/" + command, {});
      toast("操作已保存");
      refresh();
    }),
  );
}

export const reason = [["reason", "意见或原因", "textarea", [], true]];
