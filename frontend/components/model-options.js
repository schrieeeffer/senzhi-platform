import { renderTemplate } from "../templates.js";
import { html } from "../ui.js";

export function modelLabel(tag) {
  return tag || "未配置";
}

export function runtimeSummary(meta) {
  const parts = [];
  if (meta.device && meta.device !== "未报告") parts.push(meta.device);
  if (Number.isFinite(meta.inferenceMs))
    parts.push((meta.inferenceMs / 1000).toFixed(1) + " 秒");
  if (meta.generatedTokens > 0) parts.push(meta.generatedTokens + " 个生成词元");
  if (meta.decodeTps > 0) parts.push(meta.decodeTps.toFixed(1) + " 词元/秒");
  return parts.join(" · ");
}

export function recognitionEngines(mode, models) {
  const options = [];
  if (["植物识别", "动物识别", "无人机目标计数"].includes(mode)) {
    options.push([
      "vision",
      "视觉模型 · " +
        modelLabel(models.vision) +
        (models.visionAvailable ? "" : "（未就绪）"),
    ]);
  }
  if (mode !== "无人机目标计数") {
    const local = ["offline", "馆藏样本 · 特征匹配"];
    if (models.visionAvailable) options.push(local);
    else options.unshift(local);
    options.push(["external", "外部识别接口"]);
  }
  const preview = ["demo", "馆藏样本预览"];
  if (mode === "无人机目标计数" && !models.visionAvailable) options.unshift(preview);
  else options.push(preview);
  return options
    .map(([value, label]) =>
      renderTemplate("components/model-options.html#model-option", {
        value,
        label: html(label),
      }),
    )
    .join("");
}
