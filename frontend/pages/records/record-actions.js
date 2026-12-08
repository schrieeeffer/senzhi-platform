import { apiPost } from "../../api.js";
import { openReview, supplement } from "../expert/review-decision.js";
import { actionButton, reason } from "./action-button.js";
import * as U from "../../ui.js";
import { ref, url, btn, dialogForm, refresh, names, role } from "../../ui.js";

export async function actions(record, detail, holder) {
  const work = document.querySelector("#pageframe").dataset.layout === "work";
  const own = U.who.id === record.ownerId || (work && role("SUPER")),
    manager =
      work && (role("SUPER") || (role("MANAGER") && U.who.unitId === record.unitId)),
    expert = work && (role("SUPER") || (role("EXPERT") && U.who.id === record.assigneeId)),
    worker = work && (role("SUPER") || (role("WORKER") && U.who.id === record.assigneeId));
  const link = (k, q, l) =>
    holder.insertAdjacentHTML("beforeend", ref(url(k, q), l, "btn"));
  const ab = (cmd, label, defs = [], defaults = {}) =>
    actionButton(holder, record, cmd, label, defs, defaults);
  if (record.kind === "relation")
    link("list/relation", { q: record.title }, "查看关联物种");
  if (record.kind === "sample")
    link(
      "identify/" + (record.category === "音频" ? "audio" : "image"),
      { assetId: record.assetId },
      "用此样本识别",
    );
  if (!U.who.id) return;
  if (record.kind === "identify") {
    link(
      "identify/" + (record.category === "声音辨识" ? "audio" : "image"),
      { assetId: record.assetId, category: record.category },
      "重新识别",
    );
    if (record.state === "成功")
      link(
        "new/observation",
        { identifyId: record.id, title: record.category + "观察" },
        "保存为观察",
      );
  }
  if (record.kind === "observation") {
    // 单条观察的 id 和退回理由经 actionButton 传给 RecordController.act。
    // Workflows.act 把 return 分派给 Fieldwork.returnObservation，保存补正记录。
    if (detail.canReturnObservation) ab("return", "退回这条观察", reason);
    if (own && ["草稿", "需补正"].includes(record.state))
      link("edit/" + record.id, {}, "编辑观察");
    if (own && record.state !== "草稿") {
      // WorkspaceController.choices 返回 experts。下拉框显示专家姓名，选中编号随复核表单作为 assigneeId 提交。
      const ch = await U.choices();
      holder.append(
        btn("申请专家复核", () =>
          dialogForm(
            "申请专家复核",
            [
              [
                "assigneeId",
                "受理专家",
                "select",
                [["", "由管理员分派"], ...ch.experts.map((x) => [x.id, x.name])],
              ],
              ["body", "观察背景", "textarea"],
            ],
            // parentId 指向已有的观察，body 是复核背景，assigneeId 指定专家。
            // RecordController.create → Workflows.create 的 review 分支建立复核单。
            (v) => apiPost("/api/create/review", { ...v, parentId: record.id }),
          ),
        ),
      );
    }
    if (
      manager &&
      record.taskId &&
      !record.details.verified &&
      !record.details.exceptionApproved
    )
      // 这里传观察 id 和定位例外的原因。
      // RecordController.act → Workflows.act 的 exception 分支更新这条观察的位置核查结果。
      ab("exception", "批准定位例外", reason);
    if (own || (work && role("ADMIN", "EXPERT", "SUPER")))
      link("list/review", { parentId: record.id, space: "work" }, "查看复核");
  }
  if (record.kind === "sample") {
    if (detail.canReadOriginal)
      holder.insertAdjacentHTML(
        "beforeend",
        // 这里传的是附件 assetId。MediaController.original → MediaService.original 再检查原件权限，
        // 然后把原始文件返回给浏览器。
        ref("/api/file/" + record.assetId + "/original", "查看原始文件", "btn"),
      );
    if (work && detail.canDelete) link("edit/" + record.id, {}, "修改物种关联");
  }
  if (record.kind === "post") {
    if (own && ["已发布", "退回修改", "草稿"].includes(record.state))
      link("edit/" + record.id, {}, "编辑分享");
    if (record.state === "已发布") {
      holder.append(
        btn(
          detail.liked && detail.liked.length ? "取消点赞" : "点赞 " + detail.likes,
          async () => {
            if (detail.liked.length)
              // 取消点赞时把帖子 id 交给 RecordController.act，Workflows.act 的 unlike 分支移除当前用户的点赞。
              await apiPost("/api/action/" + record.id + "/unlike", {});
            // 新增点赞时传 parentId 指向帖子，RecordController.create → Workflows.create 写入 like，
            // 随后重新读帖子的点赞数。
            else await apiPost("/api/create/like", { parentId: record.id });
            refresh();
          },
        ),
      );
      for (const [k, label] of [
        ["comment", "评论"],
        ["report", "举报"],
      ])
        holder.append(
          btn(label, () =>
            dialogForm(label, [["body", "内容", "textarea", [], true]], (v) =>
              // 同一个弹窗用 k 区分评论与举报。parentId 指向帖子，body 是填写的内容。
              // RecordController.create 把二者交给 Workflows.create 对应分支。
              apiPost("/api/create/" + k, { ...v, parentId: record.id }),
            ),
          ),
        );
    }
  }
  if (
    role("SUPER", "ADMIN") &&
    ["post", "suggestion", "expertApplication"].includes(record.kind)
  ) {
    // 帖子、修订建议和专家申请共用审核按钮。id 指定被审记录，
    // approve 或 return 以及退回理由交 Workflows.act 按记录类型处理。
    if (record.state === "待审核") {
      ab("approve", "审核通过");
      ab("return", "退回修改", reason);
    }
    if (record.kind === "post" && record.state === "已发布") ab("hide", "下架", reason);
  }
  // 举报 id、resolve 和处理说明经 RecordController.act 交 Workflows.act 的 report 分支，
  // 处理结果在举报详情中读取。
  if (record.kind === "report" && role("SUPER", "ADMIN") && record.state === "待处理")
    ab("resolve", "处理举报", reason);
  // 以下按钮针对专家问题或复核单。
  // RecordController.act 将工单 id、操作名和表单字段经 Workflows.act 交 ExpertCases.transition，
  // 按状态处理分派、接收、补充和答复。
  if (["question", "review"].includes(record.kind)) {
    if (work && record.state === "待分配" && role("ADMIN", "SUPER")) {
      // WorkspaceController.choices 提供专家名单。assign 提交所选 assigneeId，
      // 由 ExpertCases.transition 分派工单。
      let ch = await U.choices();
      ab("assign", "分派专家", [
        ["assigneeId", "受理专家", "select", ch.experts.map((x) => [x.id, x.name]), true],
      ]);
    }
    if (record.state === "待接收" && expert) {
      ab("accept", "接受分派");
      ab("reject", "拒绝接收", reason);
    }
    if (record.state === "处理中" && expert) {
      ab("more", "要求补充材料", reason);
      if (record.kind === "question") ab("answer", "提交专业答复", reason);
      else holder.append(btn("提交专业答复", () => openReview(record, detail)));
    }
    if (record.state === "待补充" && own) {
      holder.append(btn("补充材料", () => supplement(record)));
    }
    if (record.state === "已答复" && own)
      ab(
        "close",
        "确认解决",
        record.kind === "question" ? [["public", "公开这组问答", "check"]] : [],
      );
  }
  // 以下按钮把任务 id、操作名和所需说明交 RecordController.act。
  // Workflows.act 依据记录类型转交 Fieldwork.transition，由它核对任务阶段并保存结果。
  if (record.kind === "task") {
    if (manager && ["草稿", "已拒收"].includes(record.state)) {
      link("edit/" + record.id, {}, "编辑计划");
      ab("publish", "发布并分派");
    }
    if (worker && record.state === "待接收") {
      ab("accept", "接收任务");
      ab("reject", "拒收", reason);
    }
    if (worker && record.state === "待开始") ab("start", "开始执行");
    if (worker && ["进行中", "需补正"].includes(record.state)) {
      link(
        "new/" + (record.category === "地面走查" ? "observation" : "flight"),
        { taskId: record.id },
        record.category === "地面走查" ? "现场采集" : "登记架次",
      );
      ab("submit", "提交验收", [["reason", "现场总结", "textarea", [], true]]);
    }
    if (manager && record.state === "待验收") {
      ab("approve", "验收通过");
      ab("return", "退回补正", reason);
    }
    if (manager && ["待接收", "待开始", "已拒收", "需补正"].includes(record.state))
      ab("reopen", "重开新版本", reason);
    if (manager && ["草稿", "待接收", "待开始", "已拒收"].includes(record.state))
      ab("cancel", "取消任务", reason);
    for (const k of ["plan", "point", "observation", "sample", "flight"])
      link("list/" + k, { taskId: record.id }, names[k]);
  }
  // 通知只传记录 id 和 read，Workflows.act 为当前用户的这条通知登记已读，页面再刷新角标。
  if (record.kind === "notice" && record.state === "未读") ab("read", "标为已读");
  if (["area", "zone", "project"].includes(record.kind) && manager) {
    link("edit/" + record.id, {}, "编辑");
    // 区域 id、enable 或 disable 以及 reason 由 Workflows.act 的区域分支处理，保存状态和操作说明。
    if (["area", "zone"].includes(record.kind))
      ab(
        record.state === "有效" ? "disable" : "enable",
        record.state === "有效" ? "停用区域" : "恢复区域",
        reason,
      );
    if (record.kind === "area") {
      link("new/zone", { areaId: record.id }, "划分作业分区");
      link("list/task", { areaId: record.id }, "区内任务");
      link("new/task", { areaId: record.id }, "新增区内任务");
    }
  }
  if (
    work &&
    ["article", "relation", "unit", "setting", "taxon"].includes(record.kind) &&
    role("ADMIN", "SUPER")
  )
    link("edit/" + record.id, {}, "编辑");
  if (record.kind === "session") link("chat", { session: record.id }, "继续问答");
}
