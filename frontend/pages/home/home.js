import { apiGet } from "../../api.js";
import * as U from "../../ui.js";

// API 返回的 species 决定主图和热门词，照片文件由 MediaController.file 按 assetId 读取。
function fillHero(main, species) {
  const figure = main.querySelector(".hero figure");
  const featured = species.find((row) => row.assetId);
  figure.hidden = !featured;
  if (featured) {
    const photo = figure.querySelector("img");
    photo.src = "/api/file/" + featured.assetId;
    photo.alt = featured.title;
    figure.querySelector("[data-photo-name]").textContent = featured.title;
    figure.querySelector("em").textContent = featured.details.latin || "";
    const credit = figure.querySelector("small");
    credit.textContent = featured.details.photoCredit || "";
    credit.hidden = !credit.textContent;
  }
  const popular = main.querySelector(".hotwords");
  const prototype = popular.querySelector("a");
  const links = species.slice(0, 5).map(({ title }) => {
    const link = prototype.cloneNode(false);
    link.href = U.url("atlas", { q: title });
    link.textContent = title;
    return link;
  });
  popular.replaceChildren(popular.querySelector("span"), ...links);
}

function fillSpecies(main, species) {
  const list = main.querySelector("#featured-species");
  const card = document.getElementById("home-species-card");
  list.querySelector("[data-empty]").hidden = species.length > 0;
  for (const row of species.slice(0, 4)) {
    const link = card.content.firstElementChild.cloneNode(true);
    link.href = "#item/" + row.id;
    const photo = link.querySelector("img");
    photo.src = "/api/file/" + row.assetId;
    photo.alt = row.title;
    link.querySelector("strong").textContent = row.title;
    link.querySelector("em").textContent = row.details.latin || "";
    list.append(link);
  }
}

function fillFeeds(main, data) {
  const template = document.getElementById("home-feed-line");
  for (const panel of main.querySelectorAll("[data-feed]")) {
    const rows = data[panel.dataset.feed];
    const empty = panel.querySelector("[data-empty]");
    empty.hidden = rows.length > 0;
    for (const row of rows) {
      const line = template.content.firstElementChild.cloneNode(true);
      const link = line.querySelector("a");
      link.href = U.itemUrl(row.id);
      link.textContent = row.title;
      panel.insertBefore(line, empty);
    }
  }
}

export async function home(renderId) {
  const main = document.getElementById("content");
  // 把输入框的 q 交给图鉴页。species-list.js 再请求 AtlasController.searchSpecies。
  U.submit(main.querySelector("#homesearch"), ({ q }) => U.go("atlas", { q }));
  main.querySelector("[data-year]").textContent = String(new Date().getFullYear());

  // WorkspaceController.home → Reports.home 从数据库读取统计、物种和动态。
  // 数字直接写入 index.html 的四个 data-count 位置，离开首页后丢弃迟到的响应。
  let data;
  try {
    data = await apiGet("/api/home");
  } catch {
    if (renderId === U.epoch) {
      const status = main.querySelector("#home-error");
      status.hidden = false;
      status.querySelector("button").onclick = U.refresh;
    }
    return;
  }
  if (renderId !== U.epoch) return;
  for (const field of main.querySelectorAll("[data-count]")) {
    field.textContent = U.nfmt(data.counts[field.dataset.count]);
  }
  fillHero(main, data.species);
  fillSpecies(main, data.species);
  fillFeeds(main, data);
}
