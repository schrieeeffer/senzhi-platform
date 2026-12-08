import { apiGet, apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { authorLine, mediaGallery, reactionBar, bindReactions } from "./cards.js";
import { discussion } from "./discussion.js";
export async function thread(id, routeParams, renderId) {
  // 帖子 id 交给 CommunityController.post → CommunityFeed.post。正文及 media 用于详情，
  // canEdit、canRemove 控制操作入口。
  const post = await apiGet("/api/community/posts/" + id);
  if (renderId !== U.epoch) return;
  const published = post.state === "已发布";
  const own = U.who.id > 0 && post.owner_id === U.who.id;
  U.setRoot(
    renderTemplate("pages/community/thread.html#thread", {
      postId: id,
      breadcrumbCategory: U.html(post.category),
      authorLine: authorLine(post),
      title: U.html(post.title),
      categoryBadge: U.html(post.category),
      publicationState: published
        ? ""
        : renderTemplate("pages/community/thread.html#publication-state", {
            state: U.status(post.state),
          }),
      reviewNote: post.reviewNote
        ? renderTemplate("pages/community/thread.html#review-note", {
            reviewNote: U.html(post.reviewNote),
          })
        : "",
      body: U.html(post.body),
      mediaGallery: mediaGallery(post, true),
      observationId: post.observationId
        ? renderTemplate("pages/community/thread.html#linked-observation", {
            item: U.item(post.observationId, "查看关联观察"),
          })
        : "",
      reactionBar: reactionBar(post, false),
      shareActions: published
        ? renderTemplate("pages/community/thread.html#share-report-actions")
        : "",
      editLink: own && post.canEdit
        ? renderTemplate("pages/community/thread.html#edit-post", { href: U.html("#edit/" + id) })
        : "",
      deleteButton:
        own && post.canRemove
          ? renderTemplate("pages/community/thread.html#delete-post")
          : "",
      moderationActions: U.role("ADMIN", "SUPER")
        ? renderTemplate("pages/community/thread.html#moderation-record", {
            href: U.html("#item/" + id + "?space=work"),
          })
        : "",
      discussionPanel: published
        ? renderTemplate("pages/community/thread.html#discussion-panel")
        : "",
    }),
  );
  const host = document.querySelector(".forum-thread");
  bindReactions(host);
  const report = host.querySelector("[data-report]");
  if (report)
    report.onclick = () => {
      if (!U.who.id) return U.login();
      U.dialogForm("举报此帖", renderTemplate("pages/community/thread.html#report-fields"), (v) =>
        // 把帖子 id 放在 parentId，举报理由放在 body。
        // RecordController.create → Workflows.create 的 report 分支生成待处理举报。
        apiPost("/api/create/report", { parentId: id, body: v.body }),
      );
    };
  const share = host.querySelector("[data-share]");
  if (share)
    share.onclick = () =>
      U.safe(async () => {
        // 分享地址交给 CommunityPages.permalink，Java 把帖子编号转入 #thread 路由，再由本页读取详情。
        const link = new URL("/community/posts/" + id, location.origin).href;
        try {
          await navigator.clipboard.writeText(link);
          U.toast("帖子链接已复制");
        } catch {
          const dlg = U.modal(
            "分享帖子",
            renderTemplate("pages/community/thread.html#copy-link", { link: U.html(link) }),
          );
          dlg.querySelector("input").select();
        }
      });
  const remove = host.querySelector("[data-remove-post]");
  if (remove)
    remove.onclick = () =>
      // 只把这篇帖子的 id 交给 RecordController.remove。删除成功后返回“我的发布”重新查列表。
      U.removeRows("post", [id], () => U.go("community", { scope: "mine" }), "删除帖子");
  if (published) {
    const box = host.querySelector("#discussion");
    await discussion(box, post);
    if (routeParams.discussion && host.isConnected) box.scrollIntoView({ block: "start" });
  }
}
