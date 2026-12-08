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
    // part 是 # 后面的页面名，arg 是第二段的编号或类型。例如 #identify/audio 在 identify 分支中选择声音页面。
    // 下面每个分支旁写有实际页面文件。需要查某一块数据时，在对应脚本中找 apiGet 或 apiPost，再按旁边标出的 Java 方法往下读。
    switch (part) {
      // 野外作业地图 → pages/field/survey-map.html。位置和图层交互分别看 map-controls.js、area-layers.js。
      case "fieldmap":
        await fieldMap(q, mark);
        break;
      // 离线采集与轨迹 → pages/field/offline-collection.html 和同名 JS。草稿先写浏览器，补传进入 FieldExtensions.sync。
      case "fieldkit":
        await (await import("./pages/field/offline-collection.js")).fieldKit(q, mark);
        break;
      // 个体样本库 → pages/identify/individuals.html 和同名 JS，列表读取 individual 类型的记录。
      case "individuals":
        await (await import("./pages/identify/individuals.js")).individuals(mark);
        break;
      // 首页“查图鉴”搜索框 → pages/home/home.html 的 search-panel。home.js 把输入的 q 带到 #atlas。
      case "home":
        await home(mark);
        break;
      // 三个账号页面分别对应 frontend/login.html、register.html、reset.html。pages/auth/auth-form.js 按各表单的 action 提交。
      case "login":
      case "register":
      case "reset":
        await auth(part, q, mark);
        break;
      // 我的工作台 → pages/account/account.html 的 workspace-group。account.js 的 workspace 按身份显示可进入的业务。
      case "workspace":
        workspace();
        break;
      // 个人资料 → pages/account/account.html 的 profile-settings。account.js 的 profile 读取和保存个人资料。
      case "profile":
        profile();
        break;
      // 物种图鉴 → pages/atlas/species-list.html 和同名 JS。左边分类树另看 taxonomy-tree.html、taxonomy-tree.js。
      case "atlas":
        await showAtlas(q, mark);
        break;
      // 观察社区 → pages/community/feed.html。feed.js 获取信息流，cards.html 排列每条帖子。
      case "community":
        await (await import("./pages/community/feed.js")).community(q, mark);
        break;
      // 社区帖子详情 → pages/community/thread.html。discussion.html 和 discussion.js 负责评论楼层与回复。
      case "thread":
        await (await import("./pages/community/thread.js")).thread(+arg, q, mark);
        break;
      // 列表页共用 pages/records/record-list.html 和 record-list.js。arg 是记录类型，如 task 是调查任务。下面另处理社区帖子。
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
      // 详情页先由 pages/records/record-detail.js 查 row.kind。物种转 species-profile.html，社区帖子视访问场景转 thread.html，其余使用 record-detail.html。
      case "item":
        await showDetail(+arg, q, mark);
        break;
      // 调查成果与 CSV 导出 → pages/field/survey-results.html 和同名 JS。筛选交 SurveyQueryController.results，下载交 export。
      case "export":
        await showFieldResults(q, mark);
        break;
      // “角色授权及操作追踪” → pages/admin/account-audit.html 和同名 JS，后端入口在 AdminController。
      case "audit":
        await auditDesk(q, mark);
        break;
      // 系统概览 → pages/admin/overview.html。样本图表与明细在 overview-samples.html，按筛选条件从 Reports 读取统计。
      case "overview":
        await showOverview(q, mark);
        break;
      // 新建帖子用 pages/community/compose.html。其他表单由 pages/editor/record-editor.js 按 arg 选取相应业务的 forms/*.html。
      case "new":
        if (arg === "post")
          await (await import("./pages/community/compose.js")).composePost(null, q, mark);
        else await editor(arg, q, mark);
        break;
      // 编辑时先按编号读取原记录。帖子使用 compose.html，其他类型与新建共用业务字段模板，并回填原值。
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
      // “识图”和“知音”都用 pages/identify/identify.html 的 recognition 表单。identify.js 用 arg 区分 image 和 audio，频谱见 audio-tools.js。
      case "identify":
        await identify(arg, q, mark);
        break;
      // “知道自然问答” → pages/chat/chat.html 的 conversation 和 welcome。chat.js 管理发送与显示，登录用户的问题交 ChatController.ask。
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
