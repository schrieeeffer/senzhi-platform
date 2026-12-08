import { apiGet, apiPost } from "../../api.js";
import { table } from "../../components/record-table.js";
import { canCreate, listAction } from "../../layout/access.js";
import { preference, pageGo, filterBox, wireQuery } from "./list-filters.js";
import { publicResources } from "./public-resources.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import {
  html as h,
  item,
  roles,
  ref,
  head,
  setRoot,
  go,
  url,
  dialogForm,
  refresh,
  names,
  role,
} from "../../ui.js";

const commonCols = [
  ["名称 / 标题", (r) => item(r.id, r.title)],
  ["分类", (r) => h(r.category || "—")],
  ["状态", (r) => U.status(r.state)],
  ["记录人", (r) => h(r.ownerName || "—")],
  ["更新时间", (r) => h(U.date(r.updatedAt))],
];

function roleAccount(r) {
  return renderTemplate("pages/records/record-list.html#account-role", {
    roles: h(roles[r.role]),
  });
}

export async function showList(kind, filters, renderId) {
  if (kind === "species") {
    go("atlas", filters);
    return;
  }
  const path = "list/" + kind,
    params = { size: preference(), ...filters };
  const work = document.querySelector("#pageframe").dataset.layout === "work";
  if (work) params.space = "work";
  else if (["post", "question", "article", "sample", "observation"].includes(kind)) {
    params.publicOnly = true;
    delete params.state;
  }
  // 把 kind、分页和筛选条件放进请求。普通记录走 RecordController.list，
  // account、log 有独立的 AdminController.accountList、logList。
  // page.rows 填表，page.total 用于分页。species 在本函数开头转入专门的图鉴检索页。
  const sourceUrl = "/api/list/" + kind + "?" + new URLSearchParams(params);
  const page = await apiGet(sourceUrl);
  if (renderId !== U.epoch) return;
  let extra = "",
    columns = commonCols.slice();
  if (["sample", "article", "post"].includes(kind)) {
    const opts =
      kind === "sample"
        ? ["图像", "音频"]
        : kind === "article"
          ? ["科普文章", "问答指南", "林草资料", "公告"]
          : ["观察笔记", "科普分享", "求鉴定"];
    extra = renderTemplate("pages/records/record-list.html#kind-filter", {
      opts: opts
        .map((s) =>
          renderTemplate("pages/records/record-list.html#kind-option", {
            category: filters.category === s ? "selected" : "",
            s,
          }),
        )
        .join(""),
    });
  }
  if (kind === "sample")
    columns = [
      ["样本", (r) => item(r.id, r.title)],
      ["物种", (r) => (r.speciesId ? item(r.speciesId, r.speciesName) : "待鉴定")],
      ["介质", (r) => h(r.category)],
      ["作业区", (r) => h(r.areaName || "—")],
    ];
  if (kind === "log") {
    extra = renderTemplate("pages/records/record-list.html#date-range", {
      since: h(filters.since),
      until: h(filters.until),
    });
    columns = [
      ["操作", (r) => h(r.action_name)],
      [
        "对象",
        (r) => h((names[r.object_type] || r.object_type || "") + " " + (r.object_id || "")),
      ],
      ["执行身份", (r) => h((r.actor || "") + " · " + U.roleIdentity(r))],
      ["结果", (r) => h(r.next_state || r.note)],
      ["时间", (r) => h(U.date(r.created_at))],
    ];
  }
  if (kind === "account")
    columns = [
      ["姓名", (r) => h(r.name)],
      ["登录账号", (r) => h(r.login)],
      ["身份", roleAccount],
      ["状态", (r) => U.status(r.active ? "有效" : "已停用")],
      ...(page.rows.some((r) => r.canAuthorize)
        ? [
            [
              "授权",
              (r) =>
                r.canAuthorize
                  ? renderTemplate("pages/records/record-list.html#authorize-account", {
                      id: r.id,
                    })
                  : "",
            ],
          ]
        : []),
    ];
  if (kind === "area")
    columns.splice(1, 0, [
      "区内任务数",
      (r) =>
        ref(url("list/task", { areaId: r.id, space: "work" }), String(r.details.taskCount)),
    ]);
  if (kind === "task")
    columns = [
      ["调查任务", (r) => item(r.id, r.title)],
      ["执行方式", (r) => h(r.category)],
      ["作业区", (r) => h(r.areaName)],
      ["执行人", (r) => h(r.assigneeName)],
      ["进度", (r) => U.status(r.state)],
    ];
  if (kind === "session")
    columns = [
      ["会话", (r) => ref(url("chat", { session: r.id }), r.title)],
      ...columns.slice(2),
    ];
  if (kind === "favorite")
    columns = [
      ["物种", (r) => item(r.speciesId, r.title)],
      ["收藏时间", (r) => h(U.date(r.createdAt))],
    ];
  let menu =
    (canCreate(kind) &&
    (kind !== "flight" || filters.taskId) &&
    (work || ["post", "sample", "question", "observation"].includes(kind))
      ? renderTemplate("pages/records/record-list.html#create-record", {
          url: h(url("new/" + kind, filters)),
          plusIcon: U.icon("plus"),
          work: work
            ? "新增" + h(names[kind])
            : {
                question: "向专家提问",
                sample: "上传样本",
                observation: "记录观察",
              }[kind] || "发布分享",
        })
      : "") +
    (kind === "identify" ? renderTemplate("pages/records/record-list.html#start-identification") : "") +
    (kind === "session" ? renderTemplate("pages/records/record-list.html#start-chat") : "") +
    (kind === "task" && role("WORKER", "MANAGER", "SUPER")
      ? renderTemplate("pages/records/record-list.html#export-results", {
          href: h(url("export", filters)),
        })
      : "") +
    (kind === "area" ? renderTemplate("pages/records/record-list.html#map-link") : "");
  setRoot(
    renderTemplate("pages/records/record-list.html#record-list", {
      sourceUrl: h(sourceUrl),
      heading: head(names[kind] || kind, "", menu),
      searchForm: filterBox(kind, filters, extra, work),
    }),
  );
  wireQuery(path, filters);
  const host = document.querySelector("#listing");
  const paginate = (p, size) => pageGo(path, filters, p, size);
  if (
    !work &&
    ["article", "question", "observation", "sample", "relation"].includes(kind)
  ) {
    publicResources(host, kind, page, paginate);
    return;
  }
  table(
    host,
    kind,
    page,
    columns,
    paginate,
    refresh,
    listAction(kind, page, filters, work),
  );
  if (kind === "area") {
    const mapHost = document.querySelector("#areamap");
    const show = async () => {
      if (!page.rows.length) {
        mapHost.textContent = "当前条件下没有作业区";
        return;
      }
      const { areaLayers } = await import("../field/area-layers.js");
      await areaLayers(mapHost, page.rows, +filters.mapArea || page.rows[0].id);
    };
    document.querySelector("#showmap").onclick = () => {
      if (mapHost.childElementCount) mapHost.textContent = "";
      else U.safe(show);
    };
    if (filters.mapArea) await show();
  }
  document.querySelectorAll("[data-account]").forEach(
    (b) =>
      (b.onclick = () =>
        U.safe(async () => {
          const r = page.rows.find((x) => x.id === +b.dataset.account),
            // WorkspaceController.choices 返回可选单位。授权弹窗使用单位名称作为标签，以单位 id 保存。
            ch = await U.choices(),
            allowed = role("SUPER")
              ? Object.keys(roles).filter((k) => k !== "GUEST")
              : role("MANAGER")
                ? ["USER", "WORKER"]
                : ["USER", "EXPERT", "WORKER", "MANAGER"];
          const units = role("MANAGER")
            ? ch.units.filter((unit) => unit.id === U.who.unitId)
            : ch.units;
          const form = dialogForm(
            "调整 " + r.name + " 的授权",
            renderTemplate("pages/admin/account-permissions.html#fields"),
            async (v) => {
              // 路径传账号 id，弹窗把 role、unitId、active 交给 AdminController.account → Accounts.authorize。
              // 提交后再读取行状态。
              await apiPost("/api/account/" + r.id, {
                ...v,
                expectedRole: r.role,
                expectedUnit: r.unit_id,
                expectedActive: r.active,
              });
              // 如果被修改的正是当前用户，AuthController.me 重新返回生效的身份交给 U.user。
              if (r.id === U.who.id) U.user(await apiGet("/api/me"));
            },
          );
          const picks = { unitId: units };
          if (r.protectedSuper) form.elements.role.closest("label").remove();
          else picks.role = allowed.map((id) => ({ id, name: roles[id] }));
          if (role("MANAGER") && r.unit_id !== U.who.unitId) form.elements.unitId.options[0].remove();
          if (role("MANAGER") || r.protectedSuper) form.elements.active.closest("label").remove();
          U.fillForm(form, { role: r.role, unitId: r.unit_id, active: r.active }, picks);
        })),
  );
}
