import { clearSelectionNotice } from "../../components/record-table.js";
import { renderTemplate } from "../../templates.js";
import { go, html as h, ref, url, names } from "../../ui.js";
import * as U from "../../ui.js";

export const statusOpts = {
  task: [
    "草稿",
    "待接收",
    "待开始",
    "进行中",
    "待验收",
    "需补正",
    "已完成",
    "已拒收",
    "已取消",
  ],
  post: ["草稿", "待审核", "已发布", "退回修改", "已下架"],
  question: ["待分配", "待接收", "处理中", "待补充", "已答复", "已关闭"],
  review: ["待分配", "待接收", "处理中", "待补充", "已答复"],
  observation: ["草稿", "已提交", "需补正", "已通过"],
  notice: ["未读", "已读"],
  identify: ["待处理", "处理中", "成功", "失败"],
  expertApplication: ["待审核", "已通过", "退回修改"],
  suggestion: ["待审核", "已通过", "退回修改"],
};

export const preference = () => {
  const v = document.cookie.split("; ").find((x) => x.startsWith("senzhi_size="));
  return v ? Math.min(50, Math.max(1, Number(v.split("=")[1]) || 10)) : 10;
};

export function pageGo(path, q, p, s) {
  document.cookie = "senzhi_size=" + s + "; Max-Age=2592000; Path=/; SameSite=Lax";
  go(path, { ...q, page: p, size: s });
}

export function filterBox(kind, q, extra = "", showState = true) {
  return renderTemplate("pages/records/list-filters.html#list-filters", {
    keyword: h(q.q || ""),
    statusFilter:
      showState && statusOpts[kind]
        ? renderTemplate("pages/records/list-filters.html#status-filter", {
            statusOpts: statusOpts[kind]
              .map((s) =>
                renderTemplate("pages/records/list-filters.html#status-option", {
                  state: q.state === s ? "selected" : "",
                  s,
                }),
              )
              .join(""),
          })
        : "",
    domainFilters: extra,
    sortFilter: !["account", "log"].includes(kind)
      ? renderTemplate("pages/records/list-filters.html#field-filter", {
          items: [
            ["", "默认排序"],
            ["name", "名称顺序"],
            ["old", "较早记录"],
            ["updated", "最近更新"],
          ]
            .map(([k, t]) =>
              renderTemplate("pages/records/list-filters.html#field-option", {
                k,
                sort: q.sort === k ? "selected" : "",
                t,
              }),
            )
            .join(""),
        })
      : "",
  });
}

export function wireQuery(path, q) {
  const f = document.querySelector("#query");
  U.submit(f, (v) => {
    clearSelectionNotice(document.querySelector("#content"));
    go(path, { ...q, ...v, page: 1 });
  });
  f.querySelector("[data-clear]").onclick = () => {
    clearSelectionNotice(document.querySelector("#content"));
    const next = { ...q, page: 1 };
    for (const field of f.elements) if (field.name) delete next[field.name];
    go(path, next);
  };
}

export const listLink = (k, q, label) => ref(url("list/" + k, q), label || names[k], "btn");
