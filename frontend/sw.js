// Java 在启动时填入内容指纹和完整文件清单。业务数据和离线草稿不在这个缓存中。
// 这是浏览器在后台运行的 Service Worker。离线采集表单的按钮、点位与记录处理在 pages/field/offline-collection.js。
const version = "__UI_RELEASE__";
const files = /* UI_FILES */ [];
const base = "/ui/" + version + "/";
const cacheName = "senzhi-ui-" + version;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(path => new Request(base + path, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    // 仍在填写表单的旧标签页可以继续读取上一版文件。
    const older = names.filter(name => name.startsWith("senzhi-ui-") && name !== cacheName);
    await Promise.all([...older.slice(0, -1), ...names.filter(name => name.startsWith("senzhi-field-"))]
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

const entries = new Map([
  ["/", "index.html"], ["/index.html", "index.html"], ["/community", "index.html"],
  ["/login.html", "login.html"], ["/register.html", "register.html"], ["/reset.html", "reset.html"],
]);

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const entry = entries.get(url.pathname);
  if (entry && request.mode === "navigate") {
    // 页面导航先向 WebRelease.page 读取入口 HTML。断网时才从当前版本的缓存返回该入口。
    event.respondWith(fetch(request, { cache: "no-store" }).catch(async () =>
      (await caches.match(base + entry, { cacheName })) || Response.error()
    ));
    return;
  }
  const match = /^\/ui\/([a-f0-9]{64})\//.exec(url.pathname);
  if (match) {
    event.respondWith((async () =>
      // 带版本的 JS、CSS 和模板走对应版本的缓存。未命中时向 WebRelease.asset 请求路径中的文件。
      (await caches.match(request, { cacheName: "senzhi-ui-" + match[1] })) || fetch(request)
    )());
  }
});
