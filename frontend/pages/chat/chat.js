import { apiGet, apiPost } from "../../api.js";
import MarkdownIt from "../../vendor/markdown-it/markdown-it.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { modelLabel, runtimeSummary } from "../../components/model-options.js";
import { citations, reasoningTools } from "./answer-sources.js";
import { uploader } from "../../components/file-upload.js";

const h = U.html;
const markdown = new MarkdownIt({ html: false, breaks: true });
// 模型给出的外部图片由读者点开，聊天记录中的上传附件仍由平台显示。
markdown.renderer.rules.image = (tokens, index) => {
  const image = tokens[index];
  return U.ext(image.attrGet("src"), image.content || "查看图片");
};

function message(row) {
  const user = row.category === "用户",
    meta = row.details || {};
  return renderTemplate("pages/chat/chat.html#message", {
    senderClass: user ? "from-user" : "from-desk",
    senderLabel: user ? "我" : U.icon("leaf") + " 知道",
    createdAt: h(U.date(row.createdAt)),
    body: user ? h(row.body) : markdown.render(row.body || ""),
    attachment: row.assetId
      ? renderTemplate("pages/chat/chat.html#attached-photo", {
          assetId: Number(row.assetId),
        })
      : "",
    answerSources: user
      ? ""
      : renderTemplate("pages/chat/chat.html#answer-sources", {
          mode: h(meta.mode),
          model: meta.model ? " · " + h(runtimeSummary(meta)) : "",
          citations: citations(meta),
          expertLink: row.id
            ? U.ref(
                U.url("new/question", {
                  messageId: row.id,
                  title: meta.question,
                }),
                "继续请教专家 →",
              )
            : "",
          reasoningTools: reasoningTools(meta),
        }),
  });
}

export async function chat(routeParams, renderId) {
  const signed = Boolean(U.who.id),
    sessionId = Number(routeParams.session) || 0;
  const [prompts, thread, initialHistory, models] = await Promise.all([
    signed && sessionId ? [] : apiGet("/api/chat/suggestions"),
    signed && sessionId ? apiGet("/api/item/" + sessionId) : null,
    signed ? apiGet("/api/chat/history") : null,
    signed ? apiGet("/api/ai/models") : null,
  ]);
  if (renderId !== U.epoch) return;
  if (thread && (thread.row.kind !== "session" || thread.row.ownerId !== U.who.id))
    throw Error("仅可打开自己的问答会话");
  const defaultMode = signed
    ? sessionStorage.getItem("senzhi-chat-engine") ||
      (models.textAvailable ? "model" : "retrieve")
    : "demo";
  const rememberedRetrieve = sessionStorage.getItem("senzhi-chat-retrieve") !== "off";
  U.setRoot(
    renderTemplate("pages/chat/chat.html#conversation", {
      historySearch: signed
        ? renderTemplate("pages/chat/chat.html#history-search", {
            searchIcon: U.icon("search"),
          })
        : "",
      manageHistoryLink: signed
        ? U.ref("#list/session?mine=true", "管理全部会话 →", "history-manage")
        : U.ref("#login?next=chat", "登录查看历史对话 →", "history-manage"),
      modelOptions: signed
        ? renderTemplate("pages/chat/chat.html#model-options", {
            modelLabel: h(modelLabel(models.text)),
            textAvailable: models.textAvailable ? "" : "（未就绪）",
          })
        : renderTemplate("pages/chat/chat.html#guest-model-option"),
      attachmentButton: signed
        ? renderTemplate("pages/chat/chat.html#attach-photo", {
            cameraIcon: U.icon("camera"),
          })
        : "",
    }),
  );
  const studio = document.querySelector(".chat-studio"),
    log = studio.querySelector(".chat-log"),
    stream = studio.querySelector(".chat-stream"),
    form = studio.querySelector("#chat-composer"),
    input = form.elements.question,
    send = form.querySelector("[type=submit]"),
    status = form.querySelector(".chat-status"),
    model = studio.querySelector("[data-engine]"),
    retrieve = form.querySelector("[data-retrieval]");
  const mast = document.querySelector("#mast"),
    mobile = document.querySelector("#mobilelinks");
  function fitStudio() {
    const offset =
      mast.offsetHeight +
      (getComputedStyle(mobile).display === "none" ? 0 : mobile.offsetHeight);
    studio.style.setProperty("--chat-offset", offset + "px");
  }
  fitStudio();
  if (window.ResizeObserver) {
    const sizing = new ResizeObserver(() => {
      if (!studio.isConnected) sizing.disconnect();
      else fitStudio();
    });
    [mast, mobile, studio].forEach((el) => sizing.observe(el));
  }
  let historyRequest = 0,
    timer = 0,
    sending = false,
    composing = false;
  function drawer(open) {
    studio.classList.toggle("show-history", open);
    studio.querySelector(".history-toggle").setAttribute("aria-expanded", String(open));
  }
  studio.querySelector(".history-toggle").onclick = () =>
    drawer(!studio.classList.contains("show-history"));
  studio.querySelector(".history-close").onclick = () => drawer(false);
  function history(data) {
    const host = studio.querySelector("[data-history]"),
      pager = studio.querySelector("[data-history-pages]");
    studio.querySelector("[data-total]").textContent = data ? data.total : "";
    if (!data) {
      host.innerHTML = renderTemplate("pages/chat/chat.html#guest-history");
      return;
    }
    host.innerHTML =
      data.rows
        .map((r) =>
          renderTemplate("pages/chat/chat.html#history-link", {
            activeClass: Number(r.id) === sessionId ? " selected" : "",
            url: h(U.url("chat", { session: r.id })),
            title: h(r.title),
            last_at: h(U.date(r.last_at).slice(0, 10)),
            messages: h(r.messages),
          }),
        )
        .join("") ||
      renderTemplate("pages/chat/chat.html#empty-history", {
        value: studio.querySelector(".history-search input")?.value
          ? "没有匹配的会话。"
          : "还没有对话。发送第一个问题后会保存在这里。",
      });
    pager.textContent = "";
    if (data.total > 20) {
      const total = Math.ceil(data.total / 20);
      const prev = U.btn("上一页", () => loadHistory(data.page - 1)),
        next = U.btn("下一页", () => loadHistory(data.page + 1));
      prev.disabled = data.page <= 1;
      next.disabled = data.page >= total;
      pager.append(prev, document.createTextNode(data.page + " / " + total), next);
    }
  }
  async function loadHistory(page = 1) {
    const generation = ++historyRequest,
      term = studio.querySelector(".history-search input").value.trim();
    const data = await apiGet(
      "/api/chat/history?" + new URLSearchParams({ q: term, page }),
    );
    if (generation === historyRequest && studio.isConnected) history(data);
  }
  history(initialHistory);
  if (signed)
    studio.querySelector(".history-search input").oninput = () => {
      historyRequest++;
      clearTimeout(timer);
      timer = setTimeout(() => U.safe(() => loadHistory()), 180);
    };
  model.value = defaultMode;
  function controls() {
    const category = form.elements.imageGroup;
    const photoEngine = form.querySelector("[data-photo-engine]");
    if (photoEngine)
      photoEngine.textContent =
        model.value === "model"
          ? "图文问答 · " +
            modelLabel(models.vision) +
            (models.visionAvailable ? "" : "（未就绪）")
          : "照片按馆藏特征匹配";
    category.options[0].disabled = model.value === "retrieve";
    if (category.options[0].disabled && category.value === "auto") category.value = "动物";
    retrieve.disabled = model.value !== "model";
    retrieve.checked =
      model.value !== "model" || sessionStorage.getItem("senzhi-chat-retrieve") !== "off";
    send.disabled = sending || !input.value.trim();
  }
  if (model.value === "model") retrieve.checked = rememberedRetrieve;
  model.onchange = () => {
    sessionStorage.setItem("senzhi-chat-engine", model.value);
    controls();
  };
  retrieve.onchange = () =>
    sessionStorage.setItem("senzhi-chat-retrieve", retrieve.checked ? "on" : "off");
  let photo;
  if (signed) {
    const panel = form.querySelector("[data-photo]");
    const info = document.createElement("small");
    info.dataset.photoEngine = "";
    panel.prepend(info);
    photo = uploader(form.querySelector("#chatphoto"), {
      accept: "image/jpeg,image/png",
      compact: true,
      onFiles: (ids) => {
        panel.hidden = !ids.length;
      },
    });
    form.querySelector(".attach-photo").onclick = photo.choose;
  }
  const welcome = () => {
    log.innerHTML = renderTemplate("pages/chat/chat.html#welcome", {
      leafIcon: U.icon("leaf"),
      prompts: prompts
        .map((p, i) =>
          renderTemplate("pages/chat/chat.html#suggested-question", {
            promptIndex: i,
            title: h(p.title),
          }),
        )
        .join(""),
    });
    log.querySelectorAll("[data-prompt]").forEach(
      (button) =>
        (button.onclick = () => {
          const p = prompts[Number(button.dataset.prompt)];
          if (!signed) {
            guestAnswer(p);
            return;
          }
          input.value = p.title;
          controls();
          input.focus();
        }),
    );
  };
  function guestAnswer(prompt) {
    log.innerHTML =
      message({ category: "用户", body: prompt.title }) +
      message({
        body: prompt.body,
        details: {
          mode: "物种图鉴",
          referenceId: prompt.speciesId,
          referenceTitle: prompt.species,
        },
      });
    log.insertAdjacentHTML(
      "beforeend",
      renderTemplate("pages/chat/chat.html#continue-after-login", {
        ref: U.ref("#login?next=chat", "登录后继续问答", "btn"),
      }),
    );
    stream.scrollTop = stream.scrollHeight;
  }
  if (thread) {
    const recent = await apiGet("/api/list/message?parentId=" + sessionId + "&size=24");
    if (!studio.isConnected) return;
    let page = 1;
    const renderRows = (d) => d.rows.slice().reverse().map(message).join("");
    log.innerHTML = renderRows(recent);
    const more = document.createElement("button");
    more.type = "button";
    more.className = "older-messages";
    more.textContent = "查看更早的消息";
    if (recent.total > 24) log.prepend(more);
    more.onclick = () =>
      U.safe(async () => {
        more.disabled = true;
        try {
          const data = await apiGet(
            "/api/list/message?parentId=" + sessionId + "&size=24&page=" + (page + 1),
          );
          const old = stream.scrollHeight;
          more.insertAdjacentHTML("afterend", renderRows(data));
          page = data.page;
          if (page * 24 >= data.total) more.remove();
          stream.scrollTop += stream.scrollHeight - old;
        } finally {
          more.disabled = false;
        }
      });
    stream.scrollTop = stream.scrollHeight;
  } else welcome();
  studio.querySelector("[data-new]").onclick = () => {
    if (sessionId) U.go("chat");
    else {
      welcome();
      input.value = "";
      if (photo) photo.set(0);
      drawer(false);
      controls();
      input.focus();
    }
  };
  input.value = routeParams.question || "";
  input.oninput = controls;
  input.oncompositionstart = () => (composing = true);
  input.oncompositionend = () => (composing = false);
  input.onkeydown = (e) => {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing &&
      !composing &&
      e.keyCode !== 229
    ) {
      e.preventDefault();
      if (!send.disabled) send.click();
    }
  };
  controls();
  U.submit(form, async () => {
    const question = input.value.trim();
    if (!question || sending) return;
    if (!signed) {
      const prompt = prompts.find((p) => p.title === question);
      if (prompt) guestAnswer(prompt);
      else U.go("login", { next: "chat?" + new URLSearchParams({ question }) });
      return;
    }
    const assetId = photo.get()[0];
    sending = true;
    input.readOnly = true;
    controls();
    const typing = document.createElement("div");
    typing.className = "chat-pending";
    typing.setAttribute("role", "status");
    typing.innerHTML = renderTemplate("pages/chat/chat.html#pending-answer", {
      message: message({ category: "用户", body: question, assetId }),
      leafIcon: U.icon("leaf"),
      value: model.value === "model" ? "生成回答" : "查找资料",
    });
    const initial = log.querySelector(".chat-welcome");
    if (initial) initial.hidden = true;
    log.append(typing);
    stream.scrollTop = stream.scrollHeight;
    try {
      const reply = await apiPost(form.getAttribute("action"), {
        question,
        sessionId: sessionId || null,
        assetId,
        imageGroup: form.elements.imageGroup.value,
        generate: model.value === "model",
        retrieve: retrieve.checked,
      });
      if (studio.isConnected) U.go("chat", { session: reply.parentId });
    } catch (e) {
      typing.remove();
      if (initial) initial.hidden = false;
      status.textContent = e.message;
      throw e;
    } finally {
      sending = false;
      input.readOnly = false;
      controls();
    }
  });
}
