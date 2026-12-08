import { renderTemplate, templateElement } from "../../templates.js";
import { apiPost } from "../../api.js";
import { openReview, supplement } from "../expert/review-decision.js";
import { actionButton, reason } from "./action-button.js";
import * as U from "../../ui.js";
import { url, dialogForm, refresh, role } from "../../ui.js";

export async function actions(record, detail, holder) {
  const work = document.querySelector("#pageframe").dataset.layout === "work";
  const own = U.who.id === record.ownerId || (work && role("SUPER")),
    manager =
      work && (role("SUPER") || (role("MANAGER") && U.who.unitId === record.unitId)),
    expert = work && (role("SUPER") || (role("EXPERT") && U.who.id === record.assigneeId)),
    worker = work && (role("SUPER") || (role("WORKER") && U.who.id === record.assigneeId));
  const controls = templateElement("pages/records/record-actions.html#record-controls");
  function show(key) {
    const control = controls.querySelector('[data-control="' + key + '"]');
    holder.append(control);
    return control;
  }
  function link(path, query, key) {
    show(key).href = url(path, query);
  }
  function button(key, onClick) {
    const control = show(key);
    control.onclick = () => U.safe(onClick);
  }
  function transition(key, fields = "", prepare) {
    actionButton(show(key), record, fields, prepare);
  }
  if (record.kind === "relation")
    link("list/relation", { q: record.title }, "related-species");
  if (record.kind === "sample")
    link(
      "identify/" + (record.category === "音频" ? "audio" : "image"),
      { assetId: record.assetId },
      "identify-sample",
    );
  if (!U.who.id) return;
  if (record.kind === "identify") {
    link(
      "identify/" + (record.category === "声音辨识" ? "audio" : "image"),
      { assetId: record.assetId, category: record.category },
      "retry-identification",
    );
    if (record.state === "成功")
      link(
        "new/observation",
        { identifyId: record.id, title: record.category + "观察" },
        "save-observation",
      );
  }
  if (record.kind === "observation") {
    // 单条观察的 id 和退回理由经 actionButton 传给 RecordController.act。
    // Workflows.act 把 return 分派给 Fieldwork.returnObservation，保存补正记录。
    if (detail.canReturnObservation) transition("return-observation", reason);
    if (own && ["草稿", "需补正"].includes(record.state))
      link("edit/" + record.id, {}, "edit-observation");
    if (own && record.state !== "草稿") {
      // WorkspaceController.choices 返回 experts。下拉框显示专家姓名，选中编号随复核表单作为 assigneeId 提交。
      const ch = await U.choices();
      button("request-review", () => {
        const form = dialogForm(
          "申请专家复核",
          renderTemplate("pages/records/record-actions.html#request-review-fields"),
          // parentId 与表单中的观察背景、受理专家交给 RecordController.create。
          (values) => apiPost("/api/create/review", { ...values, parentId: record.id }),
        );
        U.fillForm(form, {}, { assigneeId: ch.experts });
      });
    }
    if (
      manager &&
      record.taskId &&
      !record.details.verified &&
      !record.details.exceptionApproved
    )
      // 这里传观察 id 和定位例外的原因。
      // RecordController.act → Workflows.act 的 exception 分支更新这条观察的位置核查结果。
      transition("allow-location", reason);
    if (own || (work && role("ADMIN", "EXPERT", "SUPER")))
      link("list/review", { parentId: record.id, space: "work" }, "show-reviews");
  }
  if (record.kind === "sample") {
    if (detail.canReadOriginal)
      // assetId 交给 MediaController.original，后端检查原件访问权限。
      show("original-file").href = "/api/file/" + record.assetId + "/original";
    if (work && detail.canDelete) link("edit/" + record.id, {}, "edit-sample-species");
  }
  if (record.kind === "post") {
    if (own && ["已发布", "退回修改", "草稿"].includes(record.state))
      link("edit/" + record.id, {}, "edit-post");
    if (record.state === "已发布") {
      const liked = detail.liked && detail.liked.length;
      const reaction = show(liked ? "unlike-post" : "like-post");
      if (!liked) reaction.querySelector("span").textContent = detail.likes;
      reaction.onclick = () => U.safe(async () => {
        if (detail.liked.length)
          // 取消点赞时把帖子 id 交给 RecordController.act，Workflows.act 的 unlike 分支移除当前用户的点赞。
          await apiPost("/api/action/" + record.id + "/unlike", {});
        // 新增点赞时传 parentId 指向帖子，RecordController.create → Workflows.create 写入 like，
        // 随后重新读帖子的点赞数。
        else await apiPost("/api/create/like", { parentId: record.id });
        refresh();
      });
      for (const kind of ["comment", "report"]) {
        const control = show(kind);
        control.onclick = () => U.safe(() =>
          dialogForm(control.textContent, renderTemplate("pages/records/record-actions.html#post-message"), (fields) =>
            // parentId 指向帖子，RecordController.create 按类型保存评论或举报。
            apiPost("/api/create/" + kind, { ...fields, parentId: record.id }),
          ),
        );
      }
    }
  }
  if (
    role("SUPER", "ADMIN") &&
    ["post", "suggestion", "expertApplication"].includes(record.kind)
  ) {
    // 帖子、修订建议和专家申请共用审核按钮。id 指定被审记录，
    // approve 或 return 以及退回理由交 Workflows.act 按记录类型处理。
    if (record.state === "待审核") {
      transition("approve-content");
      transition("return-content", reason);
    }
    if (record.kind === "post" && record.state === "已发布") transition("hide-post", reason);
  }
  // 举报 id、resolve 和处理说明经 RecordController.act 交 Workflows.act 的 report 分支，
  // 处理结果在举报详情中读取。
  if (record.kind === "report" && role("SUPER", "ADMIN") && record.state === "待处理")
    transition("resolve-report", reason);
  // 以下按钮针对专家问题或复核单。
  // RecordController.act 将工单 id、操作名和表单字段经 Workflows.act 交 ExpertCases.transition，
  // 按状态处理分派、接收、补充和答复。
  if (["question", "review"].includes(record.kind)) {
    if (work && record.state === "待分配" && role("ADMIN", "SUPER")) {
      // WorkspaceController.choices 提供专家名单。assign 提交所选 assigneeId，
      // 由 ExpertCases.transition 分派工单。
      let ch = await U.choices();
      transition("assign-expert", "pages/records/record-actions.html#assign-expert-fields", (form) => {
        U.fillForm(form, {}, { assigneeId: ch.experts });
      });
    }
    if (record.state === "待接收" && expert) {
      transition("accept-case");
      transition("reject-case", reason);
    }
    if (record.state === "处理中" && expert) {
      transition("request-material", reason);
      if (record.kind === "question") transition("answer-case", reason);
      else button("answer-case", () => openReview(record, detail));
    }
    if (record.state === "待补充" && own) {
      button("supply-material", () => supplement(record));
    }
    if (record.state === "已答复" && own)
      transition("close-case",
        record.kind === "question" ? "pages/records/record-actions.html#publish-answer" : "",
      );
  }
  // 以下按钮把任务 id、操作名和所需说明交 RecordController.act。
  // Workflows.act 依据记录类型转交 Fieldwork.transition，由它核对任务阶段并保存结果。
  if (record.kind === "task") {
    if (manager && ["草稿", "已拒收"].includes(record.state)) {
      link("edit/" + record.id, {}, "edit-task");
      transition("publish-task");
    }
    if (worker && record.state === "待接收") {
      transition("accept-task");
      transition("reject-task", reason);
    }
    if (worker && record.state === "待开始") transition("start-task");
    if (worker && ["进行中", "需补正"].includes(record.state)) {
      link(
        "new/" + (record.category === "地面走查" ? "observation" : "flight"),
        { taskId: record.id },
        record.category === "地面走查" ? "collect-observation" : "record-flight",
      );
      transition("submit-task", "pages/records/record-actions.html#field-summary");
    }
    if (manager && record.state === "待验收") {
      transition("approve-task");
      transition("return-task", reason);
    }
    if (manager && ["待接收", "待开始", "已拒收", "需补正"].includes(record.state))
      transition("reopen-task", reason);
    if (manager && ["草稿", "待接收", "待开始", "已拒收"].includes(record.state))
      transition("cancel-task", reason);
    for (const k of ["plan", "point", "observation", "sample", "flight"])
      link("list/" + k, { taskId: record.id }, "task-" + k);
  }
  // 通知只传记录 id 和 read，Workflows.act 为当前用户的这条通知登记已读，页面再刷新角标。
  if (record.kind === "notice" && record.state === "未读") transition("read-notice");
  if (["area", "zone", "project"].includes(record.kind) && manager) {
    link("edit/" + record.id, {}, "edit-record");
    // 区域 id、enable 或 disable 以及 reason 由 Workflows.act 的区域分支处理，保存状态和操作说明。
    if (["area", "zone"].includes(record.kind))
      transition(record.state === "有效" ? "disable-area" : "enable-area", reason);
    if (record.kind === "area") {
      link("new/zone", { areaId: record.id }, "new-zone");
      link("list/task", { areaId: record.id }, "area-tasks");
      link("new/task", { areaId: record.id }, "new-area-task");
    }
  }
  if (
    work &&
    ["article", "relation", "unit", "setting", "taxon"].includes(record.kind) &&
    role("ADMIN", "SUPER")
  )
    link("edit/" + record.id, {}, "edit-record");
  if (record.kind === "session") link("chat", { session: record.id }, "open-session");
}
