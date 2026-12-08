import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { runtimeSummary } from "../../components/model-options.js";
const h = U.html;
const percent = (value) => (100 * Number(value)).toFixed(1) + "%";

export function catalogNote(candidate) {
  if (!candidate.catalogNote) return "";
  const links = [];
  if (candidate.catalogReferenceId)
    links.push(
      U.ref(
        "#item/" + Number(candidate.catalogReferenceId),
        "核对" + candidate.name + "图鉴",
      ),
    );
  if (candidate.otherReferenceId)
    links.push(
      U.ref(
        "#item/" + Number(candidate.otherReferenceId),
        "核对" + candidate.otherReferenceName + "图鉴",
      ),
    );
  return renderTemplate("pages/identify/result-card.html#atlas-matches", {
    catalogNote: h(candidate.catalogNote),
    links: links.join(" · "),
  });
}

export function specialistResult(meta) {
  if (meta.specialistError)
    return renderTemplate("pages/identify/result-card.html#specialist-error", {
      specialistError: h(meta.specialistError),
    });
  const second = meta.specialist;
  if (!second) return "";
  const taxon = second.referenceId
    ? U.ref("#item/" + Number(second.referenceId), second.name + " · " + second.latin)
    : h(second.raw);
  return renderTemplate("pages/identify/result-card.html#specialist-review", {
    taxon,
    note: h(second.note),
    model: h(second.model),
    runtimeSummary: h(runtimeSummary(second)),
  });
}

export function resultCard(row, samplePreview, audio) {
  if (!row)
    return renderTemplate("pages/identify/result-card.html#waiting", {
      icon: U.icon(audio ? "sound" : "camera"),
      audio: audio ? "辨识" : "识别",
    });
  const d = row.details || {},
    candidates = d.candidates || [],
    first = candidates[0],
    model = String(d.mode).includes("模型");
  if (row.state === "失败")
    return renderTemplate("pages/identify/result-card.html#failed", { error: h(d.error) });
  const main =
    d.count != null
      ? String(d.correctedCount ?? d.count) + " 个目标"
      : d.individual || first?.name || row.speciesName || "待确定";
  return renderTemplate("pages/identify/result-card.html#result", {
    mode: h(d.mode),
    previewBadge: samplePreview ? "样本预览" : "任务 #" + h(row.id),
    speciesName: h(main),
    latin: h(first?.latin || ""),
    confidence:
      first || d.similarity != null
        ? renderTemplate("pages/identify/result-card.html#confidence", {
            percent: percent(d.similarity ?? first.score),
            model: d.model ? "模型自评" : model ? "相似度" : "模拟分值",
          })
        : "",
    candidates: candidates.length
      ? renderTemplate("pages/identify/result-card.html#candidates", {
          candidates: candidates
            .map((candidate) => {
              const score = Math.min(100, Math.max(0, Number(candidate.score) * 100));
              const cells = renderTemplate(
                "pages/identify/result-card.html#candidate-score",
                {
                  name: h(candidate.name),
                  score,
                  percent: percent(candidate.score),
                },
              );
              const row = candidate.id
                ? renderTemplate("pages/identify/result-card.html#species-link", {
                    id: Number(candidate.id),
                    cells,
                  })
                : renderTemplate("pages/identify/result-card.html#unlinked-species", {
                    cells,
                  });
              return row + catalogNote(candidate);
            })
            .join(""),
        })
      : "",
    evidence: d.evidence
      ? renderTemplate("pages/identify/result-card.html#visual-evidence", {
          evidence: h(d.evidence),
        })
      : "",
    specialistResult: specialistResult(d),
    source: h(d.source),
    model: d.model
      ? renderTemplate("pages/identify/result-card.html#runtime", {
          runtimeSummary: h(runtimeSummary(d)),
        })
      : "",
    taskState: !samplePreview
      ? renderTemplate("pages/identify/result-card.html#task-state", {
          state: h(row.state),
          finishedAt: d.finishedAt ? " · " + h(U.date(d.finishedAt)) : "",
        })
      : "",
  });
}
