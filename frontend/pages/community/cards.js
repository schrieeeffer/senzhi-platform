import { apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

import { photoCredit } from "./credit.js";

const h = U.html;
export const categories = ["观察笔记", "科普分享", "求鉴定"];
export const postLink = (id) => "#thread/" + Number(id);
export function authorLine(post) {
  return renderTemplate("pages/community/cards.html#author", {
    from: h(Array.from(post.author || "匿")[0]),
    author: h(post.author),
    published_at: h(U.date(post.published_at || post.created_at).slice(0, 16)),
  });
}
export function mediaGallery(post, full = false) {
  const files = post.media || [],
    photos = files.filter((f) => f.mime.startsWith("image/")),
    shown = full ? photos : photos.slice(0, 3);
  const gallery = shown
    .map((f, i) => {
      // 详情里的原图链接使用附件 id，请求 MediaController.file → MediaService.open。
      // 列表里的照片链接打开对应的帖子。
      const link = full ? "/api/file/" + f.id : postLink(post.id);
      const caption = full ? photoCredit(f) : "";
      return renderTemplate("pages/community/cards.html#photo", {
        link,
        linkAttributes: full ? 'target="_blank" rel="noopener"' : "",
        loadingMode: i === 0 ? "eager" : "lazy",
        id: Number(f.id),
        filename: h(f.filename || post.title),
        extraPhotoCount:
          !full && i === 2 && photos.length > 3
            ? renderTemplate("pages/community/cards.html#more-photos", {
                length: photos.length - 3,
              })
            : "",
        caption,
      });
    })
    .join("");
  const audio = full
    ? files
        .filter((f) => !f.mime.startsWith("image/"))
        .map((f) =>
          f.mime.startsWith("audio/")
            ? renderTemplate("pages/community/cards.html#audio", {
                filename: h(f.filename),
                id: Number(f.id),
              })
            // 普通附件把 f.id 交给 MediaController.file，浏览器按响应的文件类型打开或下载。
            : U.ref("/api/file/" + f.id, f.filename),
        )
        .join("")
    : "";
  return (
    (gallery
      ? renderTemplate("pages/community/cards.html#media-gallery", {
          length: shown.length === 1 ? "single" : "multi",
          gallery,
        })
      : "") + audio
  );
}

export function reactionBar(post, withLink = true) {
  if (post.state !== "已发布") return "";
  const toggle = (kind, active, count, icon, label) =>
    renderTemplate("pages/community/cards.html#reaction-button", {
      kind,
      id: post.id,
      pressed: Boolean(active),
      icon: U.icon(icon),
      label,
      count: U.nfmt(count),
    });
  return renderTemplate("pages/community/cards.html#reactions", {
    likeButton: toggle("like", post.liked, post.likes, "heart", "点赞"),
    bookmarkButton: toggle("bookmark", post.saved, post.bookmarks, "star", "收藏"),
    discussionAction: withLink
      ? renderTemplate("pages/community/cards.html#discussion-link", {
          postLink: postLink(post.id),
          chatIcon: U.icon("chat"),
          comments: U.nfmt(post.comments),
        })
      : renderTemplate("pages/community/cards.html#discussion-button", {
          chatIcon: U.icon("chat"),
          comments: U.nfmt(post.comments),
        }),
  });
}
export function postCard(post, lead = false) {
  const link = postLink(post.id);
  return renderTemplate("pages/community/cards.html#post-card", {
    lead: lead ? "lead" : "",
    authorLine: authorLine(post),
    category: h(post.category),
    ref: U.ref(link, post.title),
    body: h(post.body),
    mediaGallery: mediaGallery(post),
    reactionBar: reactionBar(post),
    state: post.state !== "已发布" ? U.status(post.state) : "",
  });
}
export function bindReactions(host, after) {
  host.addEventListener("click", (e) => {
    const button = e.target.closest("[data-reaction]");
    if (!button || !host.contains(button)) return;
    if (!U.who.id) {
      U.login();
      return;
    }
    U.safe(async () => {
      button.disabled = true;
      try {
        const kind = button.dataset.reaction,
          id = button.dataset.post,
          active = button.getAttribute("aria-pressed") !== "true";
        // 路径里的 id 指向帖子，kind 区分 like 和 bookmark，active 是按钮要切换到的状态。
        // CommunityController.react 返回 active 和 count，用于更新按钮与数字。
        const answer = await apiPost("/api/community/posts/" + id + "/reactions/" + kind, {
          active,
        });
        button.setAttribute("aria-pressed", String(answer.active));
        button.querySelector("b").textContent = U.nfmt(answer.count);
        if (after) after(kind, answer.active);
      } finally {
        button.disabled = false;
      }
    });
  });
}
