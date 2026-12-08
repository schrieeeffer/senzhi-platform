// 仅在通过 Tomcat 运行时执行。跟随版本切换脚本、样式和离线缓存。
const base = new URL("./", import.meta.url).pathname;
let editing = false;
let checking = false;

export async function checkVersion() {
  if (checking || editing || document.hidden || !navigator.onLine) return;
  checking = true;
  try {
    // WebRelease.current 返回正在运行的页面版本路径。checkVersion 与当前脚本地址比较，
    // 在适合切换时重新加载入口。
    const response = await fetch("/ui/version", { cache: "no-store" });
    if (!response.ok) return;
    const latest = await response.text();
    if (latest !== base && /^\/ui\/[a-f0-9]{64}\/$/.test(latest) && !editing && !document.hidden) {
      location.reload();
    }
  } catch {
    // 服务重启或断网期间，继续使用当前页面。
  } finally {
    checking = false;
  }
}

// 正在填写表单、上传或采集时，推迟到下次切换页面再更新。
document.addEventListener("input", () => { editing = true; });
document.addEventListener("change", event => {
  if (event.target.closest("form")) editing = true;
});
document.addEventListener("click", event => {
  if (event.target.closest("form button, #kitcontrols button")) editing = true;
});
window.addEventListener("hashchange", () => {
  editing = false;
  checkVersion();
});
window.addEventListener("pageshow", checkVersion);
window.addEventListener("online", checkVersion);
document.addEventListener("visibilitychange", checkVersion);
setInterval(checkVersion, 30_000);

if (window.isSecureContext && "serviceWorker" in navigator) {
  // 浏览器用 /sw.js 注册离线脚本，WebRelease.worker 在其中写入本次打包的版本和静态文件清单。
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
}
