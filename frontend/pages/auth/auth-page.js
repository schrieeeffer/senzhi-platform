import { apiGet } from "../../api.js";
import { bindAuthForm } from "./auth-form.js";
import * as U from "../../ui.js";

const initialPage = document.querySelector("[data-auth-page]");
const pages = new Map();
let featured;

async function loadPage(kind) {
  if (!pages.has(kind)) {
    let page = initialPage?.dataset.authPage === kind ? initialPage : null;
    if (!page) {
      // kind 决定读取哪个 HTML 文件。WebRelease.asset 返回当前版本的登录、注册或重置表单。
      // loadPage 取出其中的页面节点。
      const response = await fetch(new URL(`../../${kind}.html`, import.meta.url));
      if (!response.ok) throw Error("无法加载账号表单");
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      page = doc.querySelector(`[data-auth-page="${kind}"]`);
    }
    if (!page) throw Error("账号表单缺失");
    pages.set(kind, page);
  }
  return document.importNode(pages.get(kind), true);
}

async function showPhoto(page) {
  try {
    // WorkspaceController.home → Reports.home 返回首页数据，这里只取 species 数组，
    // 为登录页挑选一张有照片的物种卡。
    featured ??= (await apiGet("/api/home")).species;
  } catch {
    return;
  }
  const species = featured.find((row) => row.assetId);
  if (!species || !page.isConnected) return;
  const box = page.querySelector("[data-visual]");
  const img = box.querySelector("[data-featured-photo]");
  img.hidden = false;
  img.alt = species.title;
  img.onload = () => img.classList.add("ready");
  // 把选中物种的 assetId 交给 MediaController.file → MediaService.open，浏览器把返回的图片显示在表单旁。
  img.src = "/api/file/" + species.assetId;
  const link = box.querySelector("[data-species]");
  link.href = U.url("item/" + species.id);
  link.textContent = species.title;
  box.querySelector("[data-latin]").textContent = species.details.latin || "";
  const credit = box.querySelector("[data-credit]");
  credit.textContent = species.details.photoCredit || "";
  credit.hidden = !credit.textContent;
}

export async function auth(kind, query, renderId) {
  const page = await loadPage(kind);
  if (renderId !== U.epoch) return;
  document.querySelector("#content").replaceChildren(page);
  const form = page.querySelector("form");
  for (const link of page.querySelectorAll("[data-auth-link]")) {
    link.href = U.url(link.dataset.authLink, query.next ? { next: query.next } : {});
  }
  const reveal = form.querySelector("[data-reveal]");
  reveal.onclick = () => {
    const input = form.elements.password;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    reveal.setAttribute("aria-pressed", String(show));
    reveal.setAttribute("aria-label", show ? "隐藏密码" : "显示密码");
    reveal
      .querySelector("[data-eye-slash]")
      .setAttribute("visibility", show ? "visible" : "hidden");
  };
  bindAuthForm(form, kind, query, (code) => showRecovery(page, code));
  for (const input of form.querySelectorAll("input:disabled, [type=submit]:disabled"))
    input.disabled = false;
  form.elements.login.focus();
  showPhoto(page);
}

function showRecovery(page, code) {
  page.querySelector("form").hidden = true;
  page.querySelector(".auth-switch").hidden = true;
  page.querySelector(".auth-heading").hidden = true;
  const section = page.querySelector("[data-recovery]");
  section.hidden = false;
  section.querySelector("[data-code]").textContent = code;
  section.querySelector("[data-copy]").onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      section.querySelector("[data-copy]").textContent = "已复制";
    } catch {
      U.toast("复制失败，请手动选择恢复码", true);
    }
  };
}
