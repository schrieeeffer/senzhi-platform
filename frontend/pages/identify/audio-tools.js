import { apiGet } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

async function spectrogram(url, node) {
  const audio = new AudioContext();
  try {
    // url 指向 MediaController.file。解码音频字节得到各时间段的采样值，spectrogram 用它们绘制频谱。
    const decoded = await audio.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const pcm = decoded.getChannelData(0),
      duration = Math.min(decoded.duration, 30),
      rate = decoded.sampleRate,
      canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 80;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(360, 80);
    const cos = [],
      sin = [];
    for (let k = 0; k < 80; k++) {
      let c = [],
        s = [];
      for (let n = 0; n < 256; n++) {
        let w = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 255);
        c.push(w * Math.cos((2 * Math.PI * n * (k + 1)) / 256));
        s.push(w * Math.sin((2 * Math.PI * n * (k + 1)) / 256));
      }
      cos.push(c);
      sin.push(s);
    }
    for (let x = 0; x < 360; x++) {
      let start = Math.floor((x / 360) * duration * rate);
      for (let k = 0; k < 80; k++) {
        let re = 0,
          im = 0;
        for (let n = 0; n < 256; n++) {
          const v = pcm[start + n] || 0;
          re += v * cos[k][n];
          im += v * sin[k][n];
        }
        const v = Math.max(
          0,
          Math.min(1, (20 * Math.log10((Math.hypot(re, im) + 1e-7) / 128) + 85) / 85),
        );
        const i = ((79 - k) * 360 + x) * 4;
        pixels.data.set([16 + 165 * v, 49 + 172 * v, 55 + 72 * v, 255], i);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    canvas.style.width = "100%";
    canvas.setAttribute("aria-label", "实测短时傅里叶声谱");
    node.textContent = "";
    node.append(
      canvas,
      document.createTextNode(
        "实测声谱 · 0–" +
          duration.toFixed(1) +
          " 秒 · 0–" +
          Math.round((rate * 80) / 256) +
          " Hz · 256 点 Hann 窗",
      ),
    );
  } finally {
    await audio.close();
  }
}

function wav(samples, rate) {
  let data = new ArrayBuffer(44 + 2 * samples.length),
    dv = new DataView(data);
  const str = (at, s) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(at + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  dv.setUint32(4, data.byteLength - 8, true);
  str(8, "WAVEfmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  str(36, "data");
  dv.setUint32(40, 2 * samples.length, true);
  samples.forEach((v, i) =>
    dv.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, v)) * 32767, true),
  );
  return new File([data], "现场录音.wav", { type: "audio/wav" });
}

export function recognitionTools(form, audio, up) {
  const panel = document.createElement("section");
  panel.className = "section";
  form.querySelector("[data-comparison]").append(panel);
  panel.innerHTML = renderTemplate("pages/identify/audio-tools.html#history-comparison");
  // 把 mine=true 和数量上限交给 RecordController.list。
  // 用返回的识别记录 id、title、state 填两组历史记录选项。
  apiGet("/api/list/identify?mine=true&size=100")
    .then((d) => {
      const opts = d.rows
        .map((r) =>
          renderTemplate("pages/identify/audio-tools.html#record-option", {
            id: r.id,

            title: U.html(r.title),
            state: U.html(r.state),
          }),
        )
        .join("");
      const l = panel.querySelector("[data-left]"),
        r = panel.querySelector("[data-right]");
      l.innerHTML = r.innerHTML = opts;
      if (r.options.length > 1) r.selectedIndex = 1;
      panel.querySelector("[data-compare]").onclick = () =>
        U.safe(async () => {
          if (!l.value || l.value === r.value) throw Error("请选择两条不同记录");
          const rows = await Promise.all(
            // 把选中的两个识别记录 id 分别交给 RecordController.detail。从各自 row.details 取候选、模式和校正数，
            // 显示对比。
            [l.value, r.value].map((id) => apiGet("/api/item/" + id)),
          );
          panel.querySelector("[data-diff]").innerHTML = rows
            .map(({ row: x }) =>
              renderTemplate("pages/identify/audio-tools.html#comparison-row", {
                item: U.item(x.id, x.title),
                mode: U.html(x.details.mode),
                state: U.html(x.state),
                candidates: U.html(
                  (x.details.candidates || [])
                    .map((c) => c.name + " " + c.score)
                    .join(" / ") ||
                    x.details.individual ||
                    x.details.error ||
                    "",
                ),
                correctedCount: U.html(x.details.correctedCount ?? x.details.count ?? ""),
              }),
            )
            .join("");
        });
    })
    .catch((e) => U.toast(e.message, true));
  if (!audio) {
    panel.insertAdjacentHTML(
      "beforeend",
      renderTemplate("pages/identify/individuals.html#individual-actions", {
        ref: U.ref("#individuals", "维护个体样本库", "btn"),
      }),
    );
    return;
  }
  const audioTools = document.createElement("div");
  audioTools.className = "maptools";
  form.querySelector("[data-audio-tools]").append(audioTools);
  const out = document.createElement("div");
  audioTools.after(out);
  audioTools.append(
    U.btn("分析声谱", async () => {
      const id = up.get()[0];
      if (!id) throw Error("请先选择或上传音频");
      // 把所选录音的附件 id 拼成文件地址交给 spectrogram，由它向 MediaController.file 读取音频。
      await spectrogram("/api/file/" + id, out);
    }),
  );
  let recorder, stream;
  const mic = U.btn("开始录音", async () => {
    if (recorder?.state === "recording") {
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error("浏览器录音需要 HTTPS 或 localhost。也可上传设备录音。");
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      recorder = new MediaRecorder(stream);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const limit = setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, 60000);
    recorder.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      mic.textContent = "开始录音";
      if (!mic.isConnected) return;
      await U.safe(async () => {
        const ctx = new AudioContext();
        try {
          const raw = await ctx.decodeAudioData(await new Blob(chunks).arrayBuffer());
          await up.upload(wav(raw.getChannelData(0), raw.sampleRate));
        } finally {
          await ctx.close();
        }
      });
    };
    recorder.start();
    mic.textContent = "结束并上传录音";
    window.addEventListener(
      "hashchange",
      () => {
        if (recorder?.state === "recording") recorder.stop();
      },
      { once: true },
    );
  });
  audioTools.append(mic);
}
