import { apiGet, apiPost } from "./api.js";
import { renderTemplate, templateElement } from "./templates.js";
// 跨页面共用的表单、弹窗和导航函数在这里。某块页面的布局可从 pages/ 下相应 HTML 开始。
// 例如登录控件的 name 写在 login.html，取值和提交在 pages/auth/auth-form.js。这里的 formData 负责把具名控件读成对象。
export const names = {
  species: "物种图鉴",
  taxon: "分类节点",
  sample: "样本中心",
  identify: "识别历史",
  individual: "个体样本库",
  track: "调查轨迹",
  observation: "观察记录",
  review: "专家复核",
  session: "问答会话",
  post: "社区分享",
  question: "专家问答",
  notice: "站内通知",
  favorite: "我的收藏",
  project: "调查项目",
  unit: "调查单位",
  area: "作业区",
  zone: "作业分区",
  task: "调查任务",
  point: "计划点",
  plan: "计划快照",
  flight: "巡查架次",
  exception: "定位例外",
  article: "科普与指南",
  relation: "知识关系",
  expertApplication: "专家认证",
  suggestion: "知识修订",
  report: "举报处理",
  log: "操作日志",
  account: "账号与单位成员",
  setting: "接口配置",
  comment: "评论",
  reply: "专家答复",
  message: "会话消息",
  reference: "关联资料",
};
export const roles = {
  GUEST: "游客",
  USER: "注册用户",
  EXPERT: "专家",
  WORKER: "作业人员",
  MANAGER: "单位管理者",
  ADMIN: "系统管理员",
  SUPER: "超级管理员",
};
export let who = { id: 0, role: "GUEST" },
  choicesCache = null,
  epoch = 0;
export function user(a) {
  who = a;
  choicesCache = null;
}
export function tick() {
  return ++epoch;
}
export function role(...r) {
  return r.includes(who.role);
}
export function html(v) {
  return String(v == null ? "" : v).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
export const nfmt = (v) => Number(v || 0).toLocaleString("en-US");
export const idnum = (v) => Number(v) || 0;
let iconPaths;
export function icon(name) {
  if (!iconPaths) {
    const shapes = templateElement("components/icons.html#shapes");
    iconPaths = new Map(Array.from(shapes.querySelectorAll("[data-icon]"), (path) => [
      path.dataset.icon, path.getAttribute("d"),
    ]));
  }
  return renderTemplate("components/ui-elements.html#icon", {
    iconPaths: iconPaths.get(name) || iconPaths.get("file"),
  });
}
window.addEventListener("senzhi:session-expired", () => {
  if (who.id) {
    user({ role: "GUEST", id: 0 });
    window.dispatchEvent(new Event("identitychange"));
  }
});
export async function choices() {
  // WorkspaceController.choices 按当前身份返回下拉选项。缓存复用 units、workers、experts 等数组，
  // 切换用户时由 user 清空。
  if (!choicesCache) choicesCache = await apiGet("/api/choices");
  return choicesCache;
}
export function toast(s, bad = false) {
  const el = document.getElementById("toast-notice").content.firstElementChild.cloneNode(true);
  el.classList.toggle("bad", bad);
  el.textContent = s;
  document.querySelector("#toasts").append(el);
  setTimeout(() => el.remove(), bad ? 8500 : 4400);
}
export function route() {
  const accountPage = /^\/(login|register|reset)\.html$/.exec(location.pathname);
  const hash =
      location.hash.slice(1) ||
      (accountPage
        ? accountPage[1] + location.search
        : location.pathname === "/community"
          ? "community"
          : "home"),
    i = hash.indexOf("?");
  return {
    path: i < 0 ? hash : hash.slice(0, i),
    q: Object.fromEntries(new URLSearchParams(i < 0 ? "" : hash.slice(i + 1))),
  };
}
export function url(path, q = {}) {
  const p = new URLSearchParams();
  Object.keys(q).forEach((k) => {
    if (q[k] != null && q[k] !== "" && q[k] !== false) p.set(k, q[k]);
  });
  return "#" + path + (p.toString() ? "?" + p : "");
}
export function go(path, q = {}) {
  let link = url(path, q);
  if (location.hash === link) refresh();
  else location.hash = link;
}
export function replaceRoute(path, q = {}) {
  const hash = url(path, q);
  if (location.hash === hash) refresh();
  else location.replace(hash);
}
export function refresh() {
  window.dispatchEvent(new Event("senzhi:refresh"));
}
export async function signOut() {
  // AuthController.logout 注销当前会话。请求成功后清掉本机作业身份，再把页面切回游客首页。
  await apiPost("/api/auth/logout", {});
  localStorage.removeItem("senzhi-field-owner");
  user({ id: 0, role: "GUEST" });
  go("home");
}
export function login() {
  go("login", { next: location.hash.slice(1) || route().path });
}
export function ref(href, label, cls = "") {
  return renderTemplate("components/ui-elements.html#internal-link", {
    cls: html(cls),
    href: html(href),
    label: html(label),
  });
}
export function ext(href, label) {
  return /^https?:\/\//i.test(href || "")
    ? renderTemplate("components/ui-elements.html#external-link", {
        href: html(href),
        label: html(label || href),
      })
    : html(label || href);
}
export function itemUrl(id) {
  const q = route().q;
  const work = document.querySelector("#pageframe")?.dataset.layout === "work";
  const scope = work
    ? { space: "work" }
    : q.space === "portal" || q.publicOnly === "true"
      ? { space: "portal" }
      : {};
  return url("item/" + Number(id), scope);
}
export function item(id, label) {
  return ref(itemUrl(id), label);
}
// 下拉框的每个选项使用 HTML 原型。调用方只提供显示文字、实际值和选中状态。
export function option(label, value, defaultSelected = false, selected = defaultSelected) {
  const node = templateElement("components/ui-elements.html#choice-option");
  node.textContent = label;
  node.value = value;
  node.defaultSelected = defaultSelected;
  node.selected = selected;
  return node;
}
export async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message || String(e), true);
  }
}
export function setRoot(markup) {
  document.querySelector("#content").innerHTML = markup;
}
/** 页头：标题、可选说明，以及右侧操作区（已转义的 HTML）。 */
export function head(title, desc = "", actions = "") {
  return renderTemplate("components/ui-elements.html#page-heading", {
    title: html(title),
    desc: desc
      ? renderTemplate("components/ui-elements.html#description", { desc: html(desc) })
      : "",
    actions: actions
      ? renderTemplate("components/ui-elements.html#page-actions", { actions })
      : "",
  });
}
const stateTones = {
  ok: ["已发布", "已通过", "已完成", "成功", "已答复", "有效", "已确认", "已解决"],
  run: ["进行中", "处理中"],
  bad: ["退回修改", "已下架", "失败", "已拒收", "已停用", "需补正", "无效"],
  idle: ["草稿", "已取消", "已关闭", "已读", "已归档", "未提交"],
};
/** 业务状态：圆点 + 文字。未列出的状态（待审核、待接收等）按待处理显示琥珀色。 */
export function status(state) {
  const text = String(state == null ? "" : state);
  if (!text) return "—";
  const tone = Object.keys(stateTones).find((k) => stateTones[k].includes(text)) || "warn";
  return renderTemplate("components/ui-elements.html#status", { tone, text: html(text) });
}
export function kv(pairs) {
  return renderTemplate("components/ui-elements.html#field-list", {
    pairs: pairs
      .filter((x) => x[1] != null && x[1] !== "")
      .map(([k, v]) =>
        renderTemplate("components/ui-elements.html#field-value", { k: html(k), v }),
      )
      .join(""),
  });
}
// JDBC timestamps carry an offset. Display those instants in the reader's time zone.
const localDateTime = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
export function date(value) {
  const stamp = String(value || "");
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(stamp)) {
    const instant = new Date(stamp);
    if (!Number.isNaN(instant.getTime())) return localDateTime.format(instant);
  }
  return stamp.replace("T", " ").slice(0, 19);
}
export function modal(title, inner) {
  const d = document.querySelector("#modal");
  if (d.open && d.close) d.close();
  d.innerHTML = renderTemplate("components/ui-elements.html#dialog-title", {
    title: html(title),
    inner,
  });
  d.querySelector("[data-close]").onclick = () => closeModal();
  if (d.showModal) d.showModal();
  else {
    d.classList.add("dialog-open");
    d.setAttribute("open", "");
  }
  return d;
}
export function closeModal() {
  let d = document.querySelector("#modal");
  if (d.close) d.close();
  else {
    d.removeAttribute("open");
    d.classList.remove("dialog-open");
  }
}
// HTML 定义控件和固定选项。打开页面时，把服务端返回的选项和已有值填进去。
export function fillForm(form, values, choices = {}) {
  for (const [name, rows] of Object.entries(choices)) {
    const select = form.elements.namedItem(name);
    for (const row of rows) select.add(option(row.title || row.name, row.id));
  }
  for (const input of form.querySelectorAll("[name]")) {
    const value = values[input.name];
    if (value == null) continue;
    if (input.type === "checkbox") input.checked = Boolean(value);
    else if (
      input.tagName !== "SELECT" ||
      [...input.options].some((option) => option.value === String(value))
    ) {
      input.value = value;
    }
  }
}

export function formData(f) {
  let obj = Object.fromEntries(new FormData(f));
  f.querySelectorAll("input[type=checkbox][name]").forEach(
    (el) => (obj[el.name] = el.checked),
  );
  return obj;
}
export function submit(f, handler) {
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter || f.querySelector("[type=submit]");
    if (b) b.disabled = true;
    try {
      await handler(formData(f), e);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (b) b.disabled = false;
    }
  };
}
export function dialogForm(title, fieldMarkup, handler, defaults = {}, afterSave = refresh) {
  const d = modal(
    title,
    renderTemplate("components/ui-elements.html#dialog-form", {
      fields: fieldMarkup,
    }),
  );
  const form = d.querySelector("form");
  fillForm(form, defaults);
  d.querySelector("[data-cancel]").onclick = () => closeModal();
  submit(form, async (v) => {
    await handler(v);
    closeModal();
    afterSave();
  });
  return form;
}
export function roleIdentity(row) {
  const acting = roles[row.acting_role] || row.acting_role || "";
  const login = roles[row.login_role] || row.login_role;
  return login && row.login_role !== row.acting_role
    ? login + "（以" + acting + "身份执行）"
    : acting;
}
export async function removeRows(kind, ids, after, verb = "移出") {
  const description =
    kind === "favorite"
      ? "所选的 " + ids.length + " 个物种将从我的收藏中删除。"
      : "将" +
        html(verb) +
        "所选的 " +
        ids.length +
        " 条" +
        html(names[kind] || "记录") +
        "，操作后将移出当前列表。";
  const d = modal(
    "确认" + verb,
    renderTemplate("components/ui-elements.html#confirm-removal", {
      description,
      verb: html(verb),
    }),
  );
  d.querySelector("[data-cancel]").onclick = () => closeModal();
  d.querySelector("#confirmDelete").onclick = () =>
    safe(async () => {
      const b = d.querySelector("#confirmDelete");
      b.disabled = true;
      try {
        // 把勾选的记录编号 ids 和路径里的 kind 交给 RecordController.remove。success 是成功条数，
        // failed 中每项的 id、reason 用于显示失败原因。
        const r = await apiPost("/api/remove/" + kind, { ids });
        closeModal();
        toast(
          "已" +
            verb +
            " " +
            r.success +
            " 条" +
            (r.failed.length
              ? "\n" + r.failed.map((x) => "#" + x.id + " " + x.reason).join("\n")
              : ""),
          r.failed.length > 0,
        );
        after();
      } finally {
        b.disabled = false;
      }
    });
}
