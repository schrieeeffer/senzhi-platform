import { renderTemplate, templateElement } from "../templates.js";
import * as U from "../ui.js";
import { atlasManagement } from "./access.js";
import { refreshNoticeBadge } from "../pages/account/notice-badge.js";
// 每个链接的名称和目标都写在 navigation.html。这里只根据会话角色筛选可见项。
function allowed(element) {
  const roles = element.dataset.roles;
  return !roles || U.role(...roles.split(" "));
}
function menuGroups(key) {
  const wrapper = templateElement(key);
  return Array.from(wrapper.children).filter(allowed).map((group) => [
    group.querySelector("h2").textContent,
    Array.from(group.querySelectorAll("a")).filter(allowed).map((link) => [
      link.getAttribute("href").slice(1), link.textContent,
    ]),
  ]);
}
export function workspaceGroups() {
  return menuGroups("layout/navigation.html#workspace-sections");
}

const publicKinds = new Set([
  "post",
  "question",
  "sample",
  "article",
  "relation",
  "species",
  "reference",
  "observation",
]);
export function scopedLink(path) {
  return path + (path.includes("?") ? "&" : "?") + "space=work";
}
function areaOf(path, q, kind, publicView) {
  if (
    ["home", "login", "register", "reset", "chat", "community", "new/post"].includes(
      path,
    ) ||
    path.startsWith("thread/") ||
    (kind === "post" && (q.space !== "work" || !U.role("ADMIN", "SUPER"))) ||
    (path === "list/post" && (q.mine || (q.space !== "work" && !q.state))) ||
    path.startsWith("identify/")
  )
    return "public";
  if (path === "atlas" || kind === "species") return atlasManagement(q) ? "work" : "atlas";
  const subject = kind || (path.startsWith("list/") ? path.slice(5) : "");
  if (
    (q.space === "portal" || (q.publicOnly === "true" && q.space !== "work")) &&
    (publicKinds.has(subject) || ["identify", "observation"].includes(subject))
  )
    return "public";
  if (q.space === "work" && U.who.id) return "work";
  if (path === "fieldmap" || !U.who.id) return "public";
  if (path.startsWith("item/") && publicView === false) return "work";
  if (path.startsWith("list/") && !q.mine && publicKinds.has(path.split("/")[1]))
    return "public";
  if (path.startsWith("item/") && (!kind || publicKinds.has(kind))) return "public";
  return "work";
}
function navEntry(path, label, active, work = false) {
  const href = "#" + (work ? scopedLink(path) : path);
  return renderTemplate("layout/navigation.html#nav-entry", {
    href: U.html(href),
    active: active ? ' class="active" aria-current="page"' : "",
    label: U.html(label),
  });
}
/** 登录后回到当前页面；登录、注册、找回密码页本身不带 next。 */
function loginNext(path) {
  return ["home", "login", "register", "reset"].includes(path)
    ? {}
    : { next: location.hash.slice(1) };
}
function renderNavigation(path, kind, publicView) {
  const q = U.route().q,
    me = U.who,
    layout = areaOf(path, q, kind, publicView);
  const communityView =
    layout === "public" &&
    (path === "list/post" ||
      path === "new/post" ||
      path.startsWith("thread/") ||
      kind === "post");
  const selected = communityView
    ? "community"
    : kind === "species"
      ? "atlas"
      : kind
        ? "list/" + kind
        : path;
  const frame = document.querySelector("#pageframe");
  frame.dataset.layout = layout;
  if (layout === "work" || path.startsWith("identify/") || path === "chat")
    frame.dataset.service = path.split("/")[0];
  else delete frame.dataset.service;
  const top = frame.querySelector(".globalnav");
  top.hidden = layout === "work";
  for (const link of top.querySelectorAll("a")) {
    const active = link.hash === "#" + selected;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const account = frame.querySelector(".account");
  if (me.id) {
    account.innerHTML = renderTemplate("layout/navigation.html#account-menu", {
      gridIcon: U.icon("grid"), bellIcon: U.icon("bell"),
      avatarInitial: U.html(String(me.name || me.login || "").slice(0, 1)),
      displayName: U.html(me.name), roleLabel: U.html(U.roles[me.role]),
    });
  } else {
    account.querySelector("[data-login]").href = U.url("login", loginNext(path));
  }
  refreshNoticeBadge();
  const exit = frame.querySelector(".header-exit");
  if (exit) exit.onclick = () => U.safe(U.signOut);
  let groups = [];
  if (layout === "atlas") groups = menuGroups("layout/navigation.html#atlas-shortcuts");
  if (layout === "work") {
    groups = U.role("SUPER")
      ? menuGroups("layout/navigation.html#super-shortcuts")
      : [...menuGroups("layout/navigation.html#work-shortcuts"), ...workspaceGroups()];
  }
  const rail = document.querySelector("#rail");
  rail.hidden = layout === "public";
  rail.innerHTML =
    layout === "public"
      ? ""
      : renderTemplate("layout/navigation.html#side-nav", {
          layout: layout === "work" ? "工作台导航" : "知识功能树",
          groups: groups
            .map(([label, links]) =>
              renderTemplate("layout/navigation.html#nav-group", {
                label: U.html(label),
                links: links
                  .map(([p, l]) => {
                    const [part, query] = p.split("?");
                    const params = new URLSearchParams(query || "");
                    const active =
                      selected === part &&
                      [...params].every(([k, v]) => q[k] === v) &&
                      (params.has("mine") || !q.mine) &&
                      (params.has("state") || !q.state);
                    return navEntry(p, l, active, layout === "work");
                  })
                  .join(""),
              }),
            )
            .join(""),
          navEntry: navEntry("home", "返回平台首页", false),
        });
  for (const link of document.querySelectorAll("#mobilelinks a")) {
    link.classList.toggle("active", link.hash === "#" + selected);
  }
}

// 从账号页直接进来时也读取同一份 index.html。保存原始节点，切换路由或返回首页时可以重复使用。
let layout;
export async function loadLayout() {
  if (layout) return;
  let source = document.getElementById("homesearch")?.closest("#shell");
  if (!source) {
    const response = await fetch(new URL("../index.html", import.meta.url));
    if (!response.ok) throw Error("无法加载平台页面");
    const doc = new DOMParser().parseFromString(await response.text(), "text/html");
    source = doc.getElementById("shell");
  }
  layout = source.cloneNode(true);
}

let firstPage = true;
export function shell(path) {
  if (firstPage) {
    firstPage = false;
    if (path === "home" && document.getElementById("homesearch")) {
      renderNavigation(path);
      return;
    }
  }
  const view = layout.cloneNode(true);
  if (path !== "home") {
    const loading = view.querySelector("#route-loading").content.cloneNode(true);
    view.querySelector("#content").replaceChildren(loading);
  }
  document.getElementById("shell").replaceChildren(...view.childNodes);
  renderNavigation(path);
}
export function detailNavigation(row) {
  renderNavigation(U.route().path, row.kind, row.publicView);
}
document.addEventListener(
  "click",
  (e) => {
    const link = e.target.closest?.('a[href^="#"]');
    if (
      !link ||
      !link.closest("#content") ||
      !U.who.id ||
      document.querySelector("#pageframe")?.dataset.layout !== "work"
    )
      return;
    const dst = link.getAttribute("href").slice(1);
    if (/^(item|list|new|edit)\//.test(dst) && !/[?&]space=/.test(dst))
      link.setAttribute("href", "#" + scopedLink(dst));
  },
  true,
);
