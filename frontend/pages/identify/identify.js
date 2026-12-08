import { apiGet, apiPost } from "../../api.js";
import { uploader } from "../../components/file-upload.js";
import { recognitionEngines } from "../../components/model-options.js";
import { requestReview } from "../expert/request-review.js";
import { audioPreview } from "./audio-preview.js";
import { recognitionTools } from "./audio-tools.js";
import { batchResults } from "./batch-results.js";
import { resultCard } from "./result-card.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { html as h } from "../../ui.js";

const modes = [
  ["动物识别", "动物识别"],
  ["植物识别", "植物识别"],
  ["动物个体比对", "个体比对"],
  ["无人机目标计数", "无人机计数"],
];

// 地址 #identify/image 和 #identify/audio 共用下面的识别表单。要改上传框与结果栏的排列，在同目录 identify.html 搜索 id="recognize"。
// 要查一段鸟声的来源，跟踪 samples 中的 asset_id 到 /api/file/编号。仓库自带的录音位于 assets/audio/。
export async function identify(type, routeParams, renderId) {
  const audio = type === "audio",
    signed = Boolean(U.who.id),
    mode = audio
      ? "声音辨识"
      : modes.some((x) => x[0] === routeParams.category)
        ? routeParams.category
        : "植物识别";
  const [choices, models, previewData] = await Promise.all([
    // WorkspaceController.choices 的 examples 提供样本文件和物种，experts 用于后续专家复核。
    // 示例下拉框的值是 asset_id。
    signed ? U.choices() : null,
    // ModelStatusController.models 把视觉模型名称和可用状态交给 recognitionEngines，用于组织识别方式选项。
    signed ? apiGet("/api/ai/models") : {},
    // type 区分音频与图片，category 区分具体识别任务。
    // RecognitionController.guestExample → Knowledge.guestExample 返回 sample 和预览 result，
    // 供进入页面时展示。
    apiGet(
      "/api/demo/identify?type=" +
        (audio ? "audio" : "image") +
        "&category=" +
        encodeURIComponent(mode),
    ).catch(() => null),
  ]);
  if (renderId !== U.epoch) return;
  const samples = (choices?.examples || []).filter(
    (s) => s.category === (audio ? "音频" : "图像"),
  );
  const initial = Number(routeParams.assetId || previewData?.sample?.asset_id || 0);
  const title = audio ? "声音上传与辨识" : "图像识别与观察记录",
    route = "identify/" + (audio ? "audio" : "image");
  const options = samples
    .map((x) =>
      renderTemplate("pages/identify/identify.html#sample-option", {
        assetId: Number(x.asset_id),
        title: h(x.title),
      }),
    )
    .join("");
  U.setRoot(
    renderTemplate("pages/identify/identify.html#recognition", {
      icon: U.icon(audio ? "sound" : "camera"),
      serviceLabel: audio ? "知音" : "识图",
      title,
      birdAtlasLink: audio
        ? renderTemplate("pages/identify/identify.html#bird-atlas")
        : "",
      historyLink: signed
        ? renderTemplate("pages/identify/identify.html#recognition-history")
        : renderTemplate("pages/identify/identify.html#sign-in-to-save", {
            href: h(U.url("login", { next: route })),
          }),
      modeTabs: audio
        ? ""
        : renderTemplate("pages/identify/identify.html#mode-tabs", {
            modes: modes
              .map((m) =>
                renderTemplate("pages/identify/identify.html#mode-tab", {
                  url: h(U.url(route, { category: m[0] })),
                  currentPageAttribute: mode === m[0] ? 'aria-current="page"' : "",
                  label: h(m[1]),
                }),
              )
              .join(""),
          }),
      mediaLabel: audio ? "音频素材" : "影像素材",
      samplePicker: signed
        ? renderTemplate("pages/identify/identify.html#sample-picker", { options })
        : "",
      enginePicker: signed
        ? renderTemplate("pages/identify/identify.html#engine-picker", {
            recognitionEngines: recognitionEngines(mode, models),
          })
        : "",
      uploadButton: signed
        ? renderTemplate("pages/identify/identify.html#upload-button", {
            fileIcon: U.icon("file"),
            uploadLabel: audio ? "选择音频" : "重新上传",
          })
        : "",
      submitLabel: audio ? "开始辨识" : "开始识别",
      audioTools:
        signed && audio ? renderTemplate("pages/identify/identify.html#audio-tools") : "",
      resultsHeading: audio ? "辨识结果" : "识别结果",
      recognitionSettings: signed
        ? renderTemplate("pages/identify/identify.html#recognition-settings")
        : "",
    }),
  );
  const form = document.querySelector("#recognize"),
    preview = form.querySelector("#preview"),
    result = form.querySelector("#recognition-result"),
    actions = form.querySelector("#result-actions"),
    caption = form.querySelector("#media-caption"),
    engine = form.elements.engine,
    example = form.querySelector("#example");
  let active = 0,
    ids = [],
    names = new Map(),
    current = null,
    readonlyPreview = false,
    busy = false,
    uploaderControl,
    generation = 0;
  function metadata(id) {
    return (
      samples.find((s) => s.asset_id === id) ||
      (previewData?.sample?.asset_id === id ? previewData.sample : null)
    );
  }
  function display(row, previewOnly = false) {
    current = row;
    readonlyPreview = previewOnly;
    result.innerHTML = resultCard(row, previewOnly, audio);
    actions.textContent = "";
    const target = row?.speciesId;
    if (target)
      actions.insertAdjacentHTML(
        "beforeend",
        renderTemplate("pages/identify/identify.html#species-profile-link", {
          href: h("#item/" + Number(target)),
        }),
      );
    if (row?.state === "成功") {
      actions.insertAdjacentHTML("beforeend", audio
        ? renderTemplate("pages/identify/identify.html#audio-result-actions")
        : renderTemplate("pages/identify/identify.html#image-result-actions"));
      for (const button of actions.querySelectorAll("[data-result-action]")) {
        button.onclick = () => U.safe(async () => {
          if (!signed) {
            U.go("login", {
              next:
                U.route().path + (audio ? "" : "?category=" + encodeURIComponent(mode)),
            });
            return;
          }
          const completed = readonlyPreview ? await run() : current;
          if (!completed || completed.state !== "成功") return;
          if (button.dataset.resultAction === "save")
            U.go("new/observation", {
              identifyId: completed.id,
              title: (completed.details.candidates?.[0]?.name || mode) + "观察",
            });
          else requestReview(completed, choices.experts);
        });
      }
    }
    if (row?.id)
      actions.insertAdjacentHTML(
        "beforeend",
        renderTemplate(
          row.details.count != null
            ? "pages/identify/identify.html#open-count-result"
            : "pages/identify/identify.html#open-task-result",
          { href: h(U.url("item/" + row.id, { space: "portal" })) },
        ),
      );
    const retry = result.querySelector("[data-run]");
    if (retry) retry.onclick = () => U.safe(run);
    const overlay = preview.querySelector(".count-overlay");
    if (overlay)
      overlay.innerHTML = (row?.details?.boxes || [])
        .map((box, i) =>
          renderTemplate("pages/identify/identify.html#detected-box", {
            left: box[0] * 100,
            top: box[1] * 100,
            width: box[2] * 100,
            height: box[3] * 100,
            boxNumber: String(i + 1),
          }),
        )
        .join("");
  }
  function material(list, fileNames) {
    generation++;
    ids = list;
    names = fileNames || new Map();
    active = ids[ids.length - 1] || 0;
    const info = metadata(active),
      filename = names.get(active) || info?.filename || "";
    form.querySelector("#media-type").textContent = active
      ? info?.mime?.split("/")[1]?.toUpperCase() || (audio ? "音频" : "影像")
      : "";
    if (!active)
      preview.innerHTML = renderTemplate("pages/identify/identify.html#empty-preview", {
        icon: U.icon(audio ? "sound" : "camera"),
        hint: h("选择馆藏样本或上传自己的文件"),
      });
    else if (audio) audioPreview(preview, active);
    else
      preview.innerHTML = renderTemplate("pages/identify/identify.html#image-preview", {
        title: h(info?.title || filename || "待识别影像"),
        active,
      });
    caption.innerHTML = active
      ? renderTemplate("pages/identify/identify.html#file-details", {
          title: h(info?.title || filename || "已选文件"),
          filename: h(info?.filename || filename || "附件 #" + active),
          bytes: info?.bytes ? " · " + (info.bytes / 1024).toFixed(0) + " KB" : "",
          credit: info?.credit
            ? renderTemplate("pages/identify/identify.html#file-attribution", {
                credit: U.html(info.credit),
                ext: U.ext(info.source_url, "素材出处"),
              })
            : "",
        })
      : "";
    if (example) example.value = info ? String(active) : "";
    const showPreview =
      previewData?.sample?.asset_id === active && (!signed || engine?.value === "demo");
    display(showPreview ? previewData.result : null, showPreview);
  }
  async function run() {
    if (!signed) {
      if (!previewData?.result) throw Error("暂无可预览的馆藏样本");
      display(previewData.result, true);
      return previewData.result;
    }
    if (busy) return null;
    const files = uploaderControl.get();
    if (!files.length) throw Error("请选择馆藏样本或上传文件");
    busy = true;
    const revision = generation,
      rows = [],
      submit = form.querySelector("[type=submit]"),
      label = submit.textContent;
    submit.disabled = true;
    submit.textContent = audio ? "正在辨识…" : "正在识别…";
    try {
      for (const assetId of files) {
        rows.push(
          // 每个文件单独提交。assetId 指向素材，category 选任务，engine 选识别方式，
          // testFailure 供演示模式测试失败处理。
          // RecognitionController.identify → Knowledge.identify 返回识别记录。display 取 details 展示候选或计数，
          // 多文件结果再交给 batchResults。
          await apiPost(form.getAttribute("action"), {
            category: mode,
            engine: engine.value,
            testFailure: engine.value === "demo" && form.elements.testFailure.checked,
            assetId,
          }),
        );
      }
    } finally {
      if (form.isConnected && revision === generation && rows.length) {
        display(rows[rows.length - 1]);
        if (files.length > 1) batchResults(form, rows);
      }
      busy = false;
      submit.disabled = false;
      submit.textContent = label;
    }
    return rows[rows.length - 1];
  }
  if (signed) {
    uploaderControl = uploader(form.querySelector("#upload"), {
      compact: true,
      multiple: true,
      onFiles: material,
      accept: audio ? "audio/wav,audio/mpeg" : "image/jpeg,image/png",
    });
    uploaderControl.set(initial, metadata(initial)?.filename);
    example.onchange = () =>
      uploaderControl.set(example.value, metadata(+example.value)?.filename);
    form.querySelector("[data-pick]").onclick = uploaderControl.choose;
    function configureEngine() {
      form.elements.testFailure.closest("label").hidden = engine.value !== "demo";
      form.elements.testFailure.checked = false;
      material(ids, names);
    }
    engine.onchange = configureEngine;
    configureEngine();
    recognitionTools(form, audio, uploaderControl);
  } else material(initial ? [initial] : []);
  U.submit(form, run);
}
