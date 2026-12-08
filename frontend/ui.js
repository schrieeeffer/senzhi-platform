import { apiGet, apiPost } from "./api.js";
import { renderTemplate } from "./templates.js";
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
export const iconPaths = {
  heart:
    "M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 6l-1.2-1.3a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.7a5.4 5.4 0 0 0 0-7.6z",
  leaf: "M20 3C10 2 3 6 3 13a7 7 0 0 0 7 7c7 0 11-8 10-17ZM4 20l12-12",
  home: "M3 10 12 3l9 7v10h-6v-6H9v6H3z",
  book: "M3 4q5-1 9 2 4-3 9-2v14q-5-1-9 2-4-3-9-2z M12 6v14",
  camera: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  sound: "M3 10v4m4-7v10m5-14v18m5-15v12m4-8v4",
  chat: "M3 4h18v12h-9l-6 5v-5H3z",
  search: "M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  map: "M2 5l7-3 6 3 7-3v16l-7 3-6-3-7 3z M9 2v16m6-13v16",
  users: "M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M3 21q0-7 8-7t8 7 M17 5q6 3 1 7",
  folder: "M2 6h7l2 3h11v11H2z",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21q0-8 8-8t8 8",
  bell: "M4 17h16l-2-4V9q0-6-6-6T6 9v4z M10 20q2 3 4 0",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M4 6h2m3 0h12M4 12h2m3 0h12M4 18h2m3 0h12",
  tree: "M4 3v16m0-7h8m-8 7h13 M12 9h8v5h-8z M13 17h7v5h-7z",
  pin: "M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0z M14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  box: "M3 7l9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4m-9 4v11",
  file: "M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8m-8 4h8",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2",
  check: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M8.5 12l2.5 2.5 4.5-5",
  edit: "M4 20h4L19 9l-4-4L4 16z M14 6l4 4",
  flag: "M5 21V4 M5 4h11l-2 4 2 4H5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  sliders: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4",
  layers: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  chart: "M4 20V10 M10 20V4 M16 20v-7 M3 20h18",
  route:
    "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  send: "M21 3 3 10l7 3 3 7z M10 13 21 3",
  building: "M4 21V5l8-2v18 M12 9h8v12 M3 21h18 M7 8h2m-2 4h2m-2 4h2m7-4h1m-1 4h1",
  award: "M18 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M8.5 14 7 21l5-3 5 3-1.5-7",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14 M12 17.5v.01",
  note: "M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeoff:
    "M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.3 3.9 M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  download: "M12 3v12 M7 10l5 5 5-5 M4 21h16",
  plus: "M12 5v14 M5 12h14",
  lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4",
};
export function icon(name) {
  return renderTemplate("components/ui-elements.html#icon", {
    iconPaths: iconPaths[name] || iconPaths.file,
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
  let el = document.createElement("div");
  el.className = "toast" + (bad ? " bad" : "");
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
export function item(id, label) {
  const q = route().q;
  const work = document.querySelector("#pageframe")?.dataset.layout === "work";
  const scope = work
    ? { space: "work" }
    : q.space === "portal" || q.publicOnly === "true"
      ? { space: "portal" }
      : {};
  return ref(url("item/" + Number(id), scope), label);
}
export function btn(label, fn, cls = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.className = cls;
  b.onclick = () => safe(fn);
  return b;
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
    d.style.display = "block";
    d.setAttribute("open", "");
  }
  return d;
}
export function closeModal() {
  let d = document.querySelector("#modal");
  if (d.close) d.close();
  else {
    d.removeAttribute("open");
    d.style.display = "none";
  }
}
export function fields(defs, defaults = {}) {
  return defs
    .map((f) => {
      const [key, label, type = "text", opts = [], required = false] = f;
      let value = defaults[key] == null ? "" : defaults[key],
        attr = ' name="' + html(key) + '" ' + (required ? "required" : "");
      let control;
      if (type === "select")
        control = renderTemplate("components/ui-elements.html#select", {
          attr,
          options: opts
            .map((o) => {
              let [v, t] = Array.isArray(o) ? o : [o, o];
              return renderTemplate("components/ui-elements.html#option", {
                value: html(v),
                selected: String(value) === String(v) ? "selected" : "",
                label: html(t),
              });
            })
            .join(""),
        });
      else if (type === "textarea")
        control = renderTemplate("components/ui-elements.html#textarea", {
          attr,
          value: html(value),
        });
      else if (type === "check")
        control = renderTemplate("components/ui-elements.html#checkbox", {
          attr,
          checked: value ? " checked" : "",
        });
      else
        control = renderTemplate("components/ui-elements.html#input", {
          type: html(type),
          attr,
          value: html(value),
          step: type === "number" ? 'step="any"' : "",
        });
      return renderTemplate("components/ui-elements.html#form-field", {
        widthClass: type === "textarea" ? "wide" : "",
        label: html(label),
        control,
      });
    })
    .join("");
}
// HTML 定义控件和固定选项。打开页面时，把服务端返回的选项和已有值填进去。
export function fillForm(form, values, choices = {}) {
  for (const [name, rows] of Object.entries(choices)) {
    const select = form.elements.namedItem(name);
    for (const row of rows) select.add(new Option(row.title || row.name, row.id));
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
export function dialogForm(title, defs, handler, defaults = {}, afterSave = refresh) {
  const d = modal(
    title,
    renderTemplate("components/ui-elements.html#dialog-form", {
      fields: fields(defs, defaults),
    }),
  );
  d.querySelector("[data-cancel]").onclick = () => closeModal();
  submit(d.querySelector("form"), async (v) => {
    await handler(v);
    closeModal();
    afterSave();
  });
  return d.querySelector("form");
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
