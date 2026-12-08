import { apiGet } from "../../api.js";
import { who } from "../../ui.js";

let lastOwner,
  lastCount,
  request = 0;

function paint(bell, count) {
  const badge = bell.querySelector("[data-unread]");
  badge.hidden = !count;
  badge.textContent = count > 99 ? "99+" : String(count || "");
  const label = count ? "站内通知，" + count + " 条未读" : "站内通知";
  bell.setAttribute("aria-label", label);
  bell.title = label;
}

export async function refreshNoticeBadge() {
  const owner = who.id;
  const ticket = ++request;
  const bell = document.querySelector("[data-notice-bell]");
  if (owner !== lastOwner) {
    lastOwner = owner;
    lastCount = 0;
  }
  if (!owner || !bell) return;
  paint(bell, lastCount);
  try {
    // 把当前会话交给 WorkspaceController.unreadNotices → Store.unreadNotices。
    // 取响应里的 count 更新通知角标。
    const result = await apiGet("/api/notices/unread", { cache: "no-store" });
    if (ticket === request && owner === who.id && bell.isConnected) {
      lastCount = result.count;
      paint(bell, lastCount);
    }
  } catch {
    // 保留最近一次成功的计数，回到页面时重试。
  }
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshNoticeBadge();
});
window.setInterval(() => {
  if (!document.hidden) refreshNoticeBadge();
}, 60000);
