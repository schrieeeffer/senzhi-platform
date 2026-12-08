import { renderTemplate } from "../../templates.js";
import { date, html, ref, url } from "../../ui.js";
import { cards } from "../../components/record-table.js";

const portal = { space: "portal" };

function sample(row) {
  const detail = url("item/" + row.id, portal);
  // 图像和声音样本取 row.assetId 作为文件编号。MediaController.file 返回媒体字节，
  // 交给样本卡的 img 或 audio 展示。
  const file = "/api/file/" + Number(row.assetId);
  let media = "";
  if (row.assetId && row.category === "图像")
    media = renderTemplate("pages/records/public-resources.html#audio-sample", {
      detail: html(detail),
      file,
    });
  if (row.assetId && row.category === "音频")
    media = renderTemplate("pages/records/public-resources.html#image-sample", {
      title: html(row.title),
      file,
    });
  return renderTemplate("pages/records/public-resources.html#sample-card", {
    media,
    ref: ref(detail, row.title),
    category: html(row.category),
    speciesId: row.speciesId
      ? " · " + ref(url("item/" + row.speciesId), row.speciesName || "物种档案")
      : "",
  });
}

function reading(row) {
  const excerpt = (row.body || "").replace(/\s+/g, " ").trim();
  const meta = [
    row.category,
    row.kind === "question" ? row.assigneeName : row.ownerName,
    date(row.updatedAt).slice(0, 10),
  ].filter(Boolean);
  return renderTemplate("pages/records/public-resources.html#reading-card", {
    ref: ref(url("item/" + row.id, portal), row.title),
    excerpt: excerpt
      ? renderTemplate("pages/records/public-resources.html#excerpt", {
          excerpt: html(excerpt.slice(0, 145)),
          length: excerpt.length > 145 ? "…" : "",
        })
      : "",
    meta: html(meta.join(" · ")),
  });
}

export function publicResources(parent, kind, result, onPage) {
  const media = kind === "sample";
  cards(
    parent,
    kind,
    result,
    media ? sample : reading,
    media ? "resource-samples" : "resource-reading",
    onPage,
    null,
    null,
    "没有符合条件的公开资料",
  );
}
