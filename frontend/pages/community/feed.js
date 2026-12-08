import { apiGet } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { cards, clearSelectionNotice } from "../../components/record-table.js";
import * as U from "../../ui.js";
import { categories, postCard, postLink, bindReactions } from "./cards.js";
const h = U.html;
export async function community(routeParams, renderId) {
  const scope = ["mine", "saved"].includes(routeParams.scope)
    ? routeParams.scope
    : "public";
  if (scope !== "public" && !U.who.id) {
    U.login();
    return;
  }
  const filter = {
    scope,
    category: routeParams.category || "",
    q: routeParams.q || "",
    sort: routeParams.sort === "popular" ? "popular" : "latest",
    page: routeParams.page || 1,
    size: routeParams.size || 6,
  };
  // scope、category、q、sort 和分页条件随 URL 交给 CommunityController.feed → CommunityFeed.page。
  // rows 绘制帖子，topics 提供分类计数。
  const sourceUrl = "/api/community/posts?" + new URLSearchParams(filter);
  const [postsPage, popularPosts] = await Promise.all([
    apiGet(sourceUrl),
    // 热门栏单独用 sort=popular、size=3 查询 CommunityController.feed。popularPosts.rows 只用于侧栏。
    apiGet("/api/community/posts?sort=popular&size=3"),
  ]);
  if (renderId !== U.epoch) return;
  const link = (change) => U.url("community", { ...filter, page: 1, ...change });
  const tabs = [
    ["public", "社区广场"],
    ["mine", "我的发布"],
    ["saved", "收藏的帖子"],
  ];
  const counts = Object.fromEntries(postsPage.topics.map((t) => [t.category, t.amount]));
  U.setRoot(
    renderTemplate("pages/community/feed.html#feed", {
      sourceUrl: h(sourceUrl),
      publishLink: U.ref("#new/post", "＋ 发布分享", "primary"),
      tabs: tabs
        .map(([s, l]) =>
          renderTemplate("pages/community/feed.html#scope-tab", {
            url: h(U.url("community", s === "public" ? {} : { scope: s })),
            s: s === scope ? 'aria-current="page"' : "",
            l,
          }),
        )
        .join(""),
      categoryTabs: ["", ...categories]
        .map((v) =>
          renderTemplate("pages/community/feed.html#category-tab", {
            link: h(link({ category: v })),
            activeAttribute: v === filter.category ? 'aria-current="true"' : "",
            categoryLabel: h(v || "全部"),
          }),
        )
        .join(""),
      searchSummary: filter.q
        ? renderTemplate("pages/community/feed.html#search-summary", {
            q: h(filter.q),
            total: U.nfmt(postsPage.total),
            ref: U.ref(link({ q: "" }), "清除搜索"),
          })
        : "",
      searchIcon: U.icon("search"),
      searchQuery: h(filter.q),
      categories: categories
        .map((t) =>
          renderTemplate("pages/community/feed.html#topic-link", {
            link: h(link({ category: t })),
            t: h(t),
            counts: U.nfmt(counts[t]),
          }),
        )
        .join(""),
      popularPosts: popularPosts.rows.length
        ? renderTemplate("pages/community/feed.html#popular-posts", {
            rows: popularPosts.rows
              .map((p) =>
                renderTemplate("pages/community/feed.html#popular-post", {
                  postLink: postLink(p.id),
                  title: h(p.title),
                  author: h(p.author),
                  likes: U.nfmt(p.likes),
                  comments: U.nfmt(p.comments),
                }),
              )
              .join(""),
          })
        : "",
      moderationLinks: U.role("ADMIN", "SUPER")
        ? renderTemplate("pages/community/feed.html#moderation-links", {
            postManagement: U.ref("#list/post?space=work", "帖子管理"),
            commentManagement: U.ref("#list/comment?space=work", "评论管理"),
          })
        : "",
    }),
  );
  const host = document.querySelector(".forum"),
    select = host.querySelector("[data-sort]");
  const list = host.querySelector("#community-list");
  cards(
    list,
    "post",
    { ...postsPage, maxSize: 30 },
    (row, index) => postCard(row, !index && postsPage.page === 1),
    "forum-post-list",
    (page, size) => U.go("community", { ...filter, page, size }),
    U.refresh,
    scope === "mine"
      ? {
          can: (row) => ["草稿", "退回修改"].includes(row.state),
          verb: "删除帖子",
        }
      : null,
    scope === "saved" ? "还没有符合条件的收藏" : "没有符合条件的分享",
  );
  host
    .querySelector(".forum-filters")
    .addEventListener("change", () => clearSelectionNotice(list));
  host
    .querySelector(".forum-search")
    .addEventListener("submit", () => clearSelectionNotice(list));
  host.querySelector(".forum-pills").addEventListener("click", (e) => {
    if (e.target.closest("a")) clearSelectionNotice(list);
  });
  select.value = filter.sort;
  select.onchange = () => U.go("community", { ...filter, sort: select.value, page: 1 });
  U.submit(host.querySelector(".forum-search"), (v) =>
    U.go("community", { ...filter, q: v.q.trim(), page: 1 }),
  );
  bindReactions(host, (kind, active) => {
    if (scope === "saved" && kind === "bookmark" && !active) U.refresh();
  });
}
