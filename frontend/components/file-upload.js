import { renderTemplate, templateElement } from "../templates.js";
import * as U from "../ui.js";
const { toast } = U;
export function uploader(
  host,
  {
    onFiles = null,
    multiple = false,
    accept = "image/jpeg,image/png,audio/wav,audio/mpeg",
    existing = [],
    compact = false,
  } = {},
) {
  const ids = existing.filter(Boolean).slice(),
    pending = new Set(),
    names = new Map();
  let preset = false;
  host.innerHTML = renderTemplate("components/file-upload.html#upload-control", {
    compact: compact ? " file-picker-hidden" : "",
    prompt:
      accept.startsWith("image/") && !accept.includes("audio/")
        ? "选择图像 · JPEG / PNG"
        : !accept.includes("image/")
          ? "选择音频 · WAV / MP3"
          : "附件 · JPEG / PNG / WAV / MP3",
    accept,
    multiple: multiple ? "multiple" : "",
  });
  const list = host.querySelector("[data-upload-list]");
  function draw() {
    list.innerHTML = ids
      .map((id) =>
        renderTemplate("components/file-upload.html#uploaded-file", {
          get: U.html(names.get(id) || "附件 #" + id),
          id,
        }),
      )
      .join(" ");
    if (onFiles) onFiles(ids.slice(), names);
    list.querySelectorAll("[data-drop]").forEach(
      (b) =>
        (b.onclick = () => {
          ids.splice(ids.indexOf(+b.dataset.drop), 1);
          draw();
        }),
    );
  }
  draw();
  async function upload(f, replacePreset = false) {
    if (f.size > 12 * 1024 * 1024) throw Error("文件超过 12 MiB");
    const fd = new FormData();
    fd.append("file", f);
    const p = templateElement("components/file-upload.html#upload-progress");
    p.textContent = "正在上传 " + f.name + "…";
    host.append(p);
    try {
      let id = await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        // 以 multipart 的 file 字段把文件传给 MediaController.upload → MediaService.upload。
        // 返回的 id 存进上传控件，业务表单随后把它作为 assetId 或 files 提交。
        x.open("POST", "/api/upload");
        x.setRequestHeader("X-Senzhi", "1");
        x.upload.onprogress = (e) => {
          if (e.lengthComputable)
            p.textContent = f.name + " · " + Math.round((e.loaded / e.total) * 100) + "%";
        };
        x.onload = () => {
          let body;
          try {
            body = JSON.parse(x.responseText);
          } catch (e) {
            body = {};
          }
          if (x.status >= 200 && x.status < 300) resolve(body.id);
          else reject(Error(body.error || "上传失败，请重新选择文件补传"));
        };
        x.onerror = () => reject(Error("网络中断，重新选择文件即可补传"));
        x.send(fd);
      });
      if (!multiple || (replacePreset && preset)) ids.length = 0;
      preset = false;
      names.set(id, f.name);
      if (!ids.includes(id)) ids.push(id);
      draw();
    } finally {
      p.remove();
    }
  }
  host.querySelector("input").onchange = async (e) => {
    for (const f of e.target.files) {
      let promise = upload(f, true);
      pending.add(promise);
      try {
        await promise;
      } catch (err) {
        toast(err.message, true);
      } finally {
        pending.delete(promise);
      }
    }
    e.target.value = "";
  };
  return {
    upload,
    choose: () => host.querySelector("input[type=file]").click(),
    get: () => {
      if (pending.size) throw Error("请等待文件上传完成");
      return ids.slice();
    },
    set(id, name) {
      preset = Boolean(id);
      if (name) names.set(+id, name);
      ids.length = 0;
      if (id) ids.push(+id);
      draw();
    },
  };
}
