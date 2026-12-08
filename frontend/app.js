import { apiGet } from "./api.js";
import { loadTemplates, renderTemplate } from "./templates.js";
// 地址栏 # 后面的第一段决定页面。下面的路由直接调用 pages/ 中对应的业务模块。
import { updateOverviewPage } from "./pages/admin/overview-samples.js";
import { shell } from "./layout/navigation.js";
import { canEdit, redirectFor } from "./layout/access.js";
import { fieldMap } from "./pages/field/survey-map.js";
import * as U from "./ui.js";
import { showOverview } from "./pages/admin/overview.js";
import { showAtlas } from "./pages/atlas/species-list.js";
import { showFieldResults } from "./pages/field/survey-results.js";
import { showDetail } from "./pages/records/record-detail.js";
import { showList } from "./pages/records/record-list.js";
import { editor } from "./pages/editor/record-editor.js";
import { identify } from "./pages/identify/identify.js";
import { chat } from "./pages/chat/chat.js";
import { auditDesk } from "./pages/admin/account-audit.js";
import { home } from "./pages/home/home.js";
import { auth } from "./pages/auth/auth-page.js";
import { workspace, profile } from "./pages/account/account.js";
const { html: h, ref, head, setRoot, go, url, toast, names } = U;
const routeTemplates = {
  home: ["home"],
  workspace: ["account"],
  profile: ["account"],
  chat: ["chat"],
  audit: ["admin"],
  overview: ["admin", "field"],
  fieldmap: ["field"],
  fieldkit: ["field"],
  export: ["field"],
  individuals: ["identify", "records"],
  identify: ["identify"],
  atlas: ["atlas", "records"],
  community: ["community"],
  thread: ["community"],
  list: ["records", "community", "field"],
  item: ["records", "atlas", "identify", "field", "community"],
  new: ["editor", "field", "community"],
  edit: ["editor", "field", "community"],
};

async function render(event) {
  const { path, q } = U.route();
  // Legacy shared links used "user" for the account-management list.
  if (path === "list/user") {
    U.replaceRoute("list/account", q);
    return;
  }
  const destination = redirectFor(path, q);
  if (destination) {
    if (
      (destination[0] === "workspace" || destination[0] === "login") &&
      (path.startsWith("list/") || path === "overview")
    )
      toast(U.who.id ? "当前身份无权访问此管理页面" : "请登录有权限的账号");
    U.replaceRoute(...destination);
    return;
  }
  if (event?.type === "hashchange" && path === "overview" && updateOverviewPage(q)) return;
  const mark = U.tick(),
    [part, arg] = path.split("/");
  let titles = {
    home: "平台首页",
    atlas: "物种图鉴",
    workspace: "我的工作台",
    fieldmap: "野外作业地图",
    fieldkit: "离线采集与轨迹",
    individuals: "个体样本库",
    login: "登录",
    register: "注册",
    reset: "找回密码",
    profile: "个人资料",
    overview: "系统概览",
    audit: "统计与日志",
    chat: "知道问答",
    community: "观察社区",
    thread: "社区讨论",
    identify: arg === "audio" ? "知音" : "识图",
    item: "记录详情",
    new: "新建记录",
    edit: "编辑记录",
  };
  try {
    await loadTemplates("shared", ...(routeTemplates[part] || []));
  } catch (error) {
    if (mark !== U.epoch) return;
    const host = document.querySelector("#content") || document.querySelector("#shell");
    host.textContent = error.message;
    return;
  }
  if (mark !== U.epoch) return;
  shell(path, titles[part] || names[arg] || "森知");
  document.title = (titles[part] || names[arg] || "森知") + " · 森知";
  window.scrollTo(0, 0);
  try {
    switch (part) {
      case "fieldmap":
        await fieldMap(q, mark);
        break;
      case "fieldkit":
        await (await import("./pages/field/offline-collection.js")).fieldKit(q, mark);
        break;
      case "individuals":
        await (await import("./pages/identify/individuals.js")).individuals(mark);
        break;
      case "home":
        await home(mark);
        break;
      case "login":
      case "register":
      case "reset":
        await auth(part, q, mark);
        break;
      case "workspace":
        workspace();
        break;
      case "profile":
        profile();
        break;
      case "atlas":
        await showAtlas(q, mark);
        break;
      case "community":
        await (await import("./pages/community/feed.js")).community(q, mark);
        break;
      case "thread":
        await (await import("./pages/community/thread.js")).thread(+arg, q, mark);
        break;
      case "list":
        if (
          !Object.prototype.hasOwnProperty.call(names, arg) &&
          !["like", "bookmark"].includes(arg)
        ) {
          setRoot(head("列表不存在") + ref("#home", "返回首页", "btn"));
          break;
        }
        if (arg === "post" && (q.mine || q.space !== "work")) {
          await (
            await import("./pages/community/feed.js")
          ).community({ ...q, scope: q.mine ? "mine" : "public" }, mark);
          break;
        }
        await showList(arg, q, mark);
        break;
      case "item":
        await showDetail(+arg, q, mark);
        break;
      case "export":
        await showFieldResults(q, mark);
        break;
      case "audit":
        await auditDesk(q, mark);
        break;
      case "overview":
        await showOverview(q, mark);
        break;
      case "new":
        if (arg === "post")
          await (await import("./pages/community/compose.js")).composePost(null, q, mark);
        else await editor(arg, q, mark);
        break;
      case "edit": {
        // 编辑地址里的编号交给 RecordController.detail。返回的 row.kind 决定打开社区编辑页还是通用表单，
        // row 和权限字段用于回填与权限判断。
        const d = await apiGet("/api/item/" + Number(arg));
        if (mark !== U.epoch) return;
        if (!canEdit(d.row, d)) {
          U.replaceRoute((d.row.kind === "post" ? "thread/" : "item/") + d.row.id);
          return;
        }
        if (d.row.kind === "post") {
          (await import("./layout/navigation.js")).detailNavigation(d.row);
          await (
            await import("./pages/community/compose.js")
          ).composePost(d.row.id, q, mark);
        } else await editor(d.row.kind, q, mark, { ...d.row, files: d.files });
        break;
      }
      case "identify":
        await identify(arg, q, mark);
        break;
      case "chat":
        await chat(q, mark);
        break;
      default:
        go("home");
    }
  } catch (e) {
    if (mark !== U.epoch) return;
    setRoot(
      renderTemplate("layout/route-error.html#route-error", {
        head: head("页面暂时无法打开"),
        message: h(e.message),
        ref: ref("#home", "返回首页", "btn"),
        id: !U.who.id ? ref(url("login", { next: path }), "登录", "primary") : "",
      }),
    );
    document.querySelector("#retry").onclick = render;
  }
}
document.querySelector(".skip")?.addEventListener("click", (event) => {
  event.preventDefault();
  document.getElementById("content")?.focus();
});
window.addEventListener("hashchange", render);
window.addEventListener("senzhi:refresh", render);
window.addEventListener("identitychange", () => {
  toast("会话已过期，请重新登录", true);
  render();
});
// 浏览器带会话 Cookie 查询 AuthController.me。返回的用户先交给 U.user，
// 再由 render 按身份和当前网址打开页面。
apiGet("/api/me")
  .then((a) => {
    U.user(a);
    render();
  })
  .catch(() => {
    if (
      !navigator.onLine &&
      localStorage.getItem("senzhi-field-owner") &&
      U.route().path !== "fieldkit"
    )
      go("fieldkit");
    else render();
  });
