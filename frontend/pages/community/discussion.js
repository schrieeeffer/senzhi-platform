import { apiGet, apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
const h = U.html;
function paging(data) {
  const last = Math.ceil(data.total / data.size);
  return last <= 1
    ? ""
    : renderTemplate("pages/community/discussion.html#pagination", {
        previousPage: data.page - 1,
        previousDisabled: data.page <= 1 ? "disabled" : "",
        currentPage: data.page,
        last,
        nextPage: data.page + 1,
        nextDisabled: data.page >= last ? "disabled" : "",
      });
}
export async function discussion(host, post) {
  // 帖子 id 组成评论接口的地址。读楼层用 GET 交 CommunityController.comments，
  // 发表或回复用 POST 交 CommunityController.addComment。
  const endpoint = "/api/community/posts/" + post.id + "/comments";
  let page = 1,
    request = 0;
  host.innerHTML = renderTemplate("pages/community/discussion.html#discussion");
  const floors = host.querySelector("[data-floors]");
  function compose(box, replyTo, rootId, author) {
    if (!U.who.id) {
      box.innerHTML = U.ref(
        U.url("login", { next: "thread/" + post.id + "?discussion=1" }),
        "登录后参与讨论",
        "btn",
      );
      return;
    }
    box.innerHTML = renderTemplate("pages/community/discussion.html#reply-form", {
      label: h(replyTo ? "回复 " + author : "发表评论"),
      rows: replyTo ? 2 : 3,
      cancelButton: replyTo
        ? renderTemplate("pages/community/discussion.html#cancel-reply")
        : "",
      submitLabel: replyTo ? "发表回复" : "发表评论",
    });
    const form = box.querySelector("form");
    if (replyTo) {
      form.elements.body.focus();
      form.querySelector("[data-cancel]").onclick = () => {
        box.textContent = "";
      };
    }
    U.submit(form, async (v) => {
      // 路径传帖子 id，body 是评论内容，replyTo 是被回复的评论编号。
      // CommunityController.addComment 交给 Workflows.create，前端按返回的 id 定位新评论。
      const result = await apiPost(endpoint, { body: v.body.trim(), replyTo });
      if (!host.isConnected) return;
      form.reset();
      U.toast(replyTo ? "回复已发表" : "评论已发表");
      const count = host.closest(".forum-thread")?.querySelector("[data-comments-total]");
      if (count)
        count.textContent = U.nfmt(Number(count.textContent.replace(/,/g, "")) + 1);
      await load(replyTo ? page : 1000000, rootId);
      const el = host.querySelector('[data-comment="' + result.id + '"]');
      el?.scrollIntoView({ block: "nearest" });
    });
  }
  function message(row, rootId) {
    const gone = row.body == null,
      root = row.floor_no != null;
    return renderTemplate("pages/community/discussion.html#comment", {
      levelClass: root ? "floor" : "reply",
      id: row.id,
      authorLabel: h(gone ? "该评论已移除" : row.author),
      floorNumber: root
        ? renderTemplate("pages/community/discussion.html#floor-number", {
            floor_no: Number(row.floor_no),
          })
        : "",
      created_at: h(U.date(row.created_at).slice(0, 16)),
      commentBody: !gone
        ? renderTemplate("pages/community/discussion.html#comment-actions", {
            replyMention:
              row.reply_to_id && row.reply_to_id !== rootId
                ? renderTemplate("pages/community/discussion.html#reply-mention", {
                    reply_author: h(row.reply_author || "已移除的评论"),
                  })
                : "",
            body: h(row.body),
            id: row.id,
            rootId,
            author: h(row.author),
            deleteButton:
              U.who.id > 0 && U.who.id === row.author_id
                ? renderTemplate("pages/community/discussion.html#delete-comment", {
                    id: row.id,
                  })
                : "",
          })
        : "",
    });
  }
  async function loadReplies(box, root, p = 1) {
    // 把楼层编号 root 及页码传给 CommunityController.comments → CommentThreads.page，
    // 仅用返回的 rows 和分页信息更新这个楼层的回复。
    const d = await apiGet(endpoint + "?root=" + root + "&size=4&page=" + p);
    if (!box.isConnected) return;
    box.innerHTML = d.rows.map((c) => message(c, root)).join("") + paging(d);
    box
      .querySelectorAll("[data-page]")
      .forEach(
        (b) => (b.onclick = () => U.safe(() => loadReplies(box, root, +b.dataset.page))),
      );
  }
  async function load(p, focusedRoot) {
    const generation = ++request;
    // 只提交帖子编号和页码时，CommunityController.comments 返回顶层楼层。load 用 rows 画楼层，
    // 用 total 显示页数。
    const d = await apiGet(endpoint + "?size=6&page=" + p);
    if (!host.isConnected || generation !== request) return;
    page = d.page;
    floors.innerHTML =
      d.rows
        .map((c) =>
          renderTemplate("pages/community/discussion.html#comment-thread", {
            message: message(c, c.id),
            id: c.id,
          }),
        )
        .join("") +
      (d.total ? "" : renderTemplate("pages/community/discussion.html#empty-discussion")) +
      paging(d);
    floors
      .querySelectorAll(":scope > .forum-pages [data-page]")
      .forEach((b) => (b.onclick = () => U.safe(() => load(+b.dataset.page))));
    await Promise.all(
      d.rows
        .filter((c) => c.reply_count > 0)
        .map((c) =>
          loadReplies(
            floors.querySelector('[data-for="' + c.id + '"]'),
            c.id,
            c.id === focusedRoot ? 1000000 : 1,
          ),
        ),
    );
  }
  host.onclick = (e) => {
    const reply = e.target.closest("[data-reply]"),
      remove = e.target.closest("[data-remove]");
    if (reply) {
      if (!U.who.id) return U.login();
      host.querySelectorAll("[data-inline]").forEach((x) => {
        x.textContent = "";
      });
      compose(
        reply.closest("article").querySelector("[data-inline]"),
        +reply.dataset.reply,
        +reply.dataset.root,
        reply.dataset.author,
      );
    }
    // 按钮的 data-remove 是评论编号。removeRows 交给 RecordController.remove 按 comment 删除，
    // 成功后刷新讨论。
    if (remove) U.removeRows("comment", [+remove.dataset.remove], U.refresh, "删除评论");
  };
  compose(host.querySelector("[data-composer]"));
  await load(1);
}
