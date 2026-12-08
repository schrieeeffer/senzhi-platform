import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

const clock = (seconds) => {
  if (!Number.isFinite(seconds)) return "—";
  return (
    Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0") +
    ":" +
    Math.floor(seconds % 60)
      .toString()
      .padStart(2, "0")
  );
};

export function audioPreview(host, asset) {
  host.innerHTML = renderTemplate("pages/identify/audio-preview.html#waveform");
  const player = host.querySelector("audio"),
    play = host.querySelector("[data-play]"),
    seek = host.querySelector("[data-seek]"),
    canvas = host.querySelector("canvas"),
    status = host.querySelector("[data-wave-status]");
  // 这里的 asset 是录音附件编号。
  // 播放控件和下方波形共用 MediaController.file → MediaService.open 返回的音频。
  const url = "/api/file/" + Number(asset);
  let bars = [],
    progress = 0;
  function paint() {
    const drawing = canvas.getContext("2d");
    canvas.width = 900;
    canvas.height = 200;
    drawing.clearRect(0, 0, 900, 200);
    drawing.fillStyle = "#c4d9bd";
    drawing.fillRect(0, 99, 900, 1);
    bars.forEach((value, index) => {
      const height = Math.max(1, Math.sqrt(value) * 163);
      drawing.fillStyle = index / bars.length < progress ? "#215d47" : "#7d9f6b";
      drawing.fillRect(
        index * (900 / bars.length) + 2,
        (200 - height) / 2,
        Math.max(2, 900 / bars.length - 4),
        height,
      );
    });
  }
  player.onloadedmetadata = () => {
    host.querySelector("[data-duration]").textContent = clock(player.duration);
  };
  player.ontimeupdate = () => {
    progress = player.duration ? player.currentTime / player.duration : 0;
    seek.value = Math.round(progress * 1000);
    host.querySelector("[data-elapsed]").textContent = clock(player.currentTime);
    paint();
  };
  player.onplay = () => {
    play.textContent = "Ⅱ 暂停";
    play.setAttribute("aria-label", "暂停声音");
  };
  player.onpause = () => {
    play.textContent = "▶ 播放";
    play.setAttribute("aria-label", "播放声音");
  };
  player.onerror = () => {
    status.textContent = "此音频无法播放，请重新选择文件。";
  };
  play.onclick = () =>
    U.safe(async () => {
      if (player.paused) await player.play();
      else player.pause();
    });
  seek.oninput = () => {
    if (Number.isFinite(player.duration))
      player.currentTime = (Number(seek.value) * player.duration) / 1000;
  };
  player.src = url;
  (async () => {
    const ctx = new AudioContext();
    try {
      // 读取上面文件地址的二进制响应，交给 AudioContext.decodeAudioData，再取采样值绘制波形。
      const r = await fetch(url);
      if (!r.ok) throw Error("音频暂时不可读");
      const decoded = await ctx.decodeAudioData(await r.arrayBuffer());
      if (!canvas.isConnected) return;
      const pcm = decoded.getChannelData(0),
        step = Math.max(1, Math.floor(pcm.length / 90));
      for (let i = 0; i < 90; i++) {
        let squares = 0,
          n = 0;
        for (
          let j = i * step;
          j < Math.min(pcm.length, (i + 1) * step);
          j += Math.max(1, Math.floor(step / 512))
        ) {
          squares += pcm[j] * pcm[j];
          n++;
        }
        bars.push(Math.sqrt(squares / Math.max(1, n)));
      }
      const peak = Math.max(...bars, 0.00001);
      bars = bars.map((v) => v / peak);
      status.textContent = "";
      host.querySelector("[data-duration]").textContent = clock(decoded.duration);
      paint();
    } finally {
      await ctx.close();
    }
  })().catch(() => {
    if (canvas.isConnected) status.textContent = "波形不可用，可以使用播放器试听。";
  });
}
