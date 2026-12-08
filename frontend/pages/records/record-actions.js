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
    if (detail.canReturnObservation) ab("return", "退回这条观察", reason);
    if (own && ["草稿", "需补正"].includes(record.state))
      link("edit/" + record.id, {}, "编辑观察");
    if (own && record.state !== "草稿") {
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
      ab("exception", "批准定位例外", reason);
    if (own || (work && role("ADMIN", "EXPERT", "SUPER")))
      link("list/review", { parentId: record.id, space: "work" }, "查看复核");
  }
  if (record.kind === "sample") {
    if (detail.canReadOriginal)
      holder.insertAdjacentHTML(
        "beforeend",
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
              await apiPost("/api/action/" + record.id + "/unlike", {});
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
    if (record.state === "待审核") {
      ab("approve", "审核通过");
      ab("return", "退回修改", reason);
    }
    if (record.kind === "post" && record.state === "已发布") ab("hide", "下架", reason);
  }
  if (record.kind === "report" && role("SUPER", "ADMIN") && record.state === "待处理")
    ab("resolve", "处理举报", reason);
  if (["question", "review"].includes(record.kind)) {
    if (work && record.state === "待分配" && role("ADMIN", "SUPER")) {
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
  if (record.kind === "notice" && record.state === "未读") ab("read", "标为已读");
  if (["area", "zone", "project"].includes(record.kind) && manager) {
    link("edit/" + record.id, {}, "编辑");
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
