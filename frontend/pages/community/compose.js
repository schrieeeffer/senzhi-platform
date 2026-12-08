import { apiGet, apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { uploader } from "../../components/file-upload.js";
import { categories } from "./cards.js";
import { observationPicker } from "./observation-picker.js";
export async function composePost(id, routeParams, renderId) {
  if (!U.who.id) {
    U.login();
    return;
  }
  const p = id ? await apiGet("/api/community/posts/" + id) : null;
  if (renderId !== U.epoch) return;
  if (p && !p.canEdit) {
    U.replaceRoute("thread/" + id);
    return;
  }
  U.setRoot(
    renderTemplate("pages/community/compose.html#post-form", {
      communityLink: U.ref("#community", "观察社区"),
      actionLabel: id ? "编辑" : "发布",
      heading: id ? "编辑帖子" : "发布社区分享",
      categoryOptions: categories
        .map((c) =>
          renderTemplate("pages/community/compose.html#category-option", {
            category: U.html(c),
          }),
        )
        .join(""),
      openAttribute: p?.observationId || routeParams.observationId ? "open" : "",
      backLink: U.ref("#community", "返回社区"),
    }),
  );
  const f = document.querySelector("#forum-compose");
  f.elements.title.value = p?.title || "";
  f.elements.body.value = p?.body || "";
  f.elements.category.value = p?.category || categories[0];
  observationPicker(
    f.querySelector("details"),
    p?.observationId || routeParams.observationId,
  );
  const media = new Map((p?.media || []).map((m) => [m.id, m]));
  const files = uploader(f.querySelector("[data-uploads]"), {
    multiple: true,
    existing: [...media.keys()],
    onFiles: (ids, names) => {
      f.querySelector("[data-previews]").innerHTML = ids
        .filter(
          (a) =>
            media.get(a)?.mime?.startsWith("image/") ||
            /\.(jpe?g|png)$/i.test(names?.get(a) || ""),
        )
        .map((a) => renderTemplate("pages/community/compose.html#attachment", { a }))
        .join("");
    },
  });
  let pending = false;
  f.onsubmit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const error = f.querySelector("[role=alert]");
    error.textContent = "";
    try {
      const selected = files.get();
      if (selected.length > 9) throw Error("每篇最多附九个文件");
      pending = true;
      for (const b of f.querySelectorAll("[type=submit]")) b.disabled = true;
      const body = {
        ...U.formData(f),
        files: selected,
        assetId: selected[0] || null,
        draft: event.submitter?.hasAttribute("data-draft") || false,
      };
      if (p) body.version = p.version;
      const result = await apiPost(id ? "/api/edit/" + id : "/api/create/post", body);
      if (renderId !== U.epoch) return;
      U.toast(result.state === "草稿" ? "草稿已保存" : "已提交审核");
      U.replaceRoute("thread/" + result.id);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      pending = false;
      for (const b of f.querySelectorAll("[type=submit]")) b.disabled = false;
    }
  };
}
