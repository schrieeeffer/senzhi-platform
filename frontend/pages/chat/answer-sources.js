import { renderTemplate } from "../../templates.js";
import { html, ref } from "../../ui.js";

export function citations(meta) {
  const rows = meta.references?.length
    ? meta.references
    : meta.referenceId
      ? [{ id: meta.referenceId, title: meta.referenceTitle }]
      : [];
  return rows.map((row) => ref("#item/" + Number(row.id), "来源 · " + row.title)).join("");
}

export function reasoningTools(meta) {
  const steps = meta.agentSteps || [];
  if (!steps.length) return "";
  const stats = [];
  if (meta.summaryMessages)
    stats.push("已压缩 " + Number(meta.summaryMessages) + " 条较早消息");
  if (meta.recentMessages)
    stats.push("参考了 " + Number(meta.recentMessages) + " 条近期消息");
  if (meta.recalledMessages)
    stats.push("回查 " + Number(meta.recalledMessages) + " 条用户原文");
  if (meta.pendingSummaryMessages)
    stats.push("还有 " + Number(meta.pendingSummaryMessages) + " 条待归纳");
  const memory = stats.length
    ? renderTemplate("pages/chat/answer-sources.html#tool-stats", {
        stats: stats.join("，"),
      })
    : "";
  return renderTemplate("pages/chat/answer-sources.html#tool-details", {
    steps: steps
      .map((s) =>
        renderTemplate("pages/chat/answer-sources.html#tool-step", { s: html(s) }),
      )
      .join(""),
    memory,
  });
}
