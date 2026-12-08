// 普通脚本也能在双击 HTML 时运行。静态预览使用随项目提供的照片，业务操作交给本机服务。
if (location.protocol === "file:") {
  const server = "http://127.0.0.1:18690/";
  const search = document.getElementById("homesearch");
  if (search) {
    search.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = new URLSearchParams({ q: search.elements.q.value });
      location.assign(server + "#atlas?" + query);
    });
    for (const link of document.querySelectorAll("#shell a[href]")) {
      const path = link.getAttribute("href");
      if (path.startsWith("#") && path !== "#home") link.href = server + path;
      if (path.startsWith("/api/")) link.href = new URL(path, server).href;
    }
  }
} else {
  // WebRelease.page 已将本脚本指向当前版本；相对 import 使用同一版本的资源。
  const version = import("./version-check.js").catch(() => null);
  import("./app.js").catch(() => {
    const message = document.getElementById("startup-error");
    message.hidden = false;
    message.querySelector("button").onclick = () => location.reload();
    version.then((module) => module?.checkVersion());
  });
}
