import { apiGet, apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { mapView, locate, pointDistance } from "./map-controls.js";
let db;
async function storage() {
  if (!db)
    db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("senzhi-fieldbook", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("packs", { keyPath: "key" });
        r.result.createObjectStore("queue", { keyPath: "key" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return db;
}
async function record(table, op, value) {
  const d = await storage();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(
      table,
      op === "get" || op === "getAll" ? "readonly" : "readwrite",
    );
    const req = tx.objectStore(table)[op](value);
    let result;
    req.onsuccess = () => (result = req.result);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export function readTrack(filename, raw) {
  let points = [];
  if (filename.toLowerCase().endsWith(".gpx")) {
    const xml = new DOMParser().parseFromString(raw, "application/xml");
    if (xml.querySelector("parsererror") || xml.documentElement.localName !== "gpx")
      throw Error("GPX 文件格式有误");
    let nodes = [...xml.getElementsByTagNameNS("*", "trkpt")];
    if (!nodes.length) nodes = [...xml.getElementsByTagNameNS("*", "rtept")];
    points = nodes.map((n) => ({
      longitude: n.hasAttribute("lon") ? Number(n.getAttribute("lon")) : NaN,
      latitude: n.hasAttribute("lat") ? Number(n.getAttribute("lat")) : NaN,
      time: n.getElementsByTagNameNS("*", "time")[0]?.textContent || "",
    }));
  } else {
    const g = JSON.parse(raw);
    if (g.crs && !/4326|CRS84/i.test(JSON.stringify(g.crs)))
      throw Error("请转换为 WGS84 后导入");
    const geometry = g.type === "Feature" ? g.geometry : g;
    if (geometry.type !== "LineString")
      throw Error("GeoJSON 应为一条 LineString 或包含它的 Feature");
    points = geometry.coordinates.map((v) => ({
      longitude: v[0],
      latitude: v[1],
    }));
  }
  if (
    points.length < 2 ||
    points.length > 5000 ||
    points.some(
      (p) =>
        !Number.isFinite(p.longitude) ||
        !Number.isFinite(p.latitude) ||
        Math.abs(p.longitude) > 180 ||
        Math.abs(p.latitude) > 90,
    )
  )
    throw Error("轨迹须有2–5000个有效的 WGS84 坐标点");
  return points;
}
export async function fieldKit(routeParams, renderId) {
  const owner =
    U.who.id || (!navigator.onLine && Number(localStorage.getItem("senzhi-field-owner")));
  if (!owner || (U.who.id && !U.role("SUPER", "WORKER", "MANAGER"))) {
    U.setRoot(
      renderTemplate("pages/field/offline-collection.html#guest-prompt", {
        head: U.head("离线采集与轨迹"),
        ref: U.ref("#login?next=fieldkit", "登录", "btn"),
      }),
    );
    return;
  }

  const packKey = String(owner);
  let pack = await record("packs", "get", packKey),
    tasks = pack?.tasks || [],
    selected = +routeParams.taskId || 0;
  if (renderId !== U.epoch) return;
  U.setRoot(
    renderTemplate("pages/field/offline-collection.html#collection-workspace", {
      head: U.head(
        "离线采集与轨迹",
        "出发前下载本人任务和地理底图。草稿与附件保存在此设备，恢复连接后以原账号补传。",
      ),
    }),
  );
  const el = (id) => document.getElementById(id),
    status = (msg) => {
      if (renderId === U.epoch) el("kitstatus").textContent = msg;
    };
  let map,
    active = false,
    timer,
    serial = 0,
    fix,
    track = [],
    trackKey = null,
    task,
    syncing = false;
  function stop() {
    active = false;
    serial++;
    clearTimeout(timer);
  }

  async function listQueue() {
    const items = (await record("queue", "getAll")).filter((x) => x.owner === owner);
    if (renderId !== U.epoch) return;
    const host = el("kitqueue");
    host.innerHTML =
      items
        .map((x) =>
          renderTemplate("pages/field/offline-collection.html#queued-record", {
            title: U.html(x.body.title),
            kind: x.body.kind === "track" ? x.body.points.length + " 个点" : "观察草稿",
            key: x.key,
          }),
        )
        .join("") || renderTemplate("pages/field/offline-collection.html#empty-queue");
    for (const b of host.querySelectorAll("button"))
      b.onclick = () =>
        U.safe(async () => {
          if (confirm("移除这份尚在本机的草稿和附件？")) {
            await record("queue", "delete", b.dataset.discard);
            await listQueue();
          }
        });
    return items;
  }
  async function sync() {
    if (syncing || active || !navigator.onLine) return;
    syncing = true;
    try {
      // 向 AuthController.me 查询正在使用的账号 id，与本机草稿的 owner 核对后才开始补传。
      const account = await apiGet("/api/me");
      if (account.id !== owner) throw Error("请使用保存草稿的同一账号登录");
      const records = (await record("queue", "getAll")).filter((x) => x.owner === owner);
      let count = 0;
      const errors = [];
      for (const rec of records)
        try {
          const body = { ...rec.body, clientId: rec.key };
          if (body.kind === "track" && body.points.length < 2)
            throw Error("轨迹不足两个点");
          const files = [];
          for (const f of rec.files || []) {
            const fd = new FormData();
            fd.append("file", f, f.name);
            // 每个草稿附件先作为 file 上传给 MediaController.upload。按顺序收集返回的 id，放进下面补传请求的 files。
            files.push((await apiPost("/api/upload", fd)).id);
          }
          if (files.length) body.files = files;
          // clientId 让 FieldExtensions.sync 识别重复补传。taskId、planId 对应任务与计划。
          // observation 交给 Fieldwork.observation，track 由 sync 保存坐标序列。
          // 服务端成功返回后才删除 IndexedDB 中的这条草稿。失败时保留供重试。
          await apiPost("/api/field/sync", body);
          await record("queue", "delete", rec.key);
          count++;
        } catch (e) {
          errors.push(rec.body.title + "：" + e.message);
        }
      status(
        "已补传 " +
          count +
          " 条" +
          (errors.length ? "。仍在本机：" + errors.join(" / ") : "。"),
      );
    } finally {
      syncing = false;
      await listQueue();
    }
  }
  const online = () => U.safe(sync);
  window.addEventListener("online", online);
  window.addEventListener(
    "hashchange",
    () => {
      stop();
      window.removeEventListener("online", online);
    },
    { once: true },
  );
  el("sendqueue").onclick = online;
  el("downloadpack").onclick = () =>
    U.safe(async () => {
      const rows = [];
      let page = 1,
        total = 0;
      do {
        // 向 RecordController.list 分页读取可见的 task。这里再挑本账号可采集的任务，准备写入设备的离线包。
        const d = await apiGet("/api/list/task?size=100&page=" + page);
        rows.push(...d.rows);
        total = d.total;
        page++;
      } while (rows.length < total);
      const allowed = rows.filter(
        (r) =>
          ["进行中", "需补正"].includes(r.state) &&
          (U.role("SUPER") || r.assigneeId === owner),
      );
      const saved = [];
      for (const r of allowed) {
        // 把每个任务 id 交给 RecordController.detail → RecordDetails.read。
        // row、points 等详情供断网时显示计划和选择采集点。
        const d = await apiGet("/api/item/" + r.id);
        const flights =
          d.row.category === "无人机巡查"
            // 无人机任务再按 taskId 向 RecordController.list 查询 flight，筛出当前计划的架次，
            // 离线采集时可把记录关联到该架次。
            ? (await apiGet("/api/list/flight?size=100&taskId=" + r.id)).rows.filter(
                (f) => f.parentId === d.row.details.planId,
              )
            : [];
        saved.push({ row: d.row, points: d.points || [], flights });
      }
      await (await import("./basemap.js")).basemap();
      const now = new Date().toISOString();
      await record("packs", "put", { key: packKey, tasks: saved, at: now });
      localStorage.setItem("senzhi-field-owner", owner);
      tasks = saved;
      choose();
      status("已保存 " + saved.length + " 项执行中的任务及离线底图 · " + U.date(now));
    });
  function choose() {
    const select = el("kittask");
    select.innerHTML = tasks
      .map((t) =>
        renderTemplate("pages/field/offline-collection.html#task-option", {
          id: t.row.id,
          title: U.html(t.row.title),
        }),
      )
      .join("");
    if (tasks.some((t) => t.row.id === selected)) select.value = selected;
    select.onchange = () => {
      stop();
      selected = +select.value;
      renderTask();
    };
    renderTask();
  }
  function renderTask() {
    stop();
    task = tasks.find((t) => t.row.id === +el("kittask").value);
    fix = null;
    track = [];
    trackKey = null;
    const host = el("kitcontrols");
    host.innerHTML = "";
    const coords = () => track.map((p) => [p.longitude, p.latitude]);
    const pins =
      task?.points.map((p) => ({
        xy: [+p.details.longitude, +p.details.latitude],
        label: p.title,
      })) || [];
    const options = {
      areas: task ? [{ name: task.row.title, geometry: task.row.details.boundary }] : [],
      route: task?.row.details.route || [],
      actual: [],
      points: pins,
      pick: (xy) => {
        if (!host.querySelector("form")) return;
        form.longitude.value = xy[0];
        form.latitude.value = xy[1];
        form.locationSource.value = "地图";
      },
    };
    map = mapView(el("kitmap"), options);
    if (!task) {
      host.innerHTML = renderTemplate("pages/field/offline-collection.html#empty-tasks");
      return;
    }
    const common = () => ({
      taskId: task.row.id,
      planId: task.row.details.planId,
      flightId: host.querySelector("[data-flight]")?.value || null,
      crs: "WGS84",
    });
    host.innerHTML = renderTemplate(
      "pages/field/offline-collection.html#tracking-controls",
      {
        category:
          task.row.category === "地面走查"
            ? renderTemplate("pages/field/offline-collection.html#observation-draft")
            : "",
      },
    );
    if (task.row.category === "无人机巡查")
      host.insertAdjacentHTML(
        "afterbegin",
        renderTemplate("pages/field/offline-collection.html#flight-selector", {
          flights: (task.flights || [])
            .map((f) =>
              renderTemplate("pages/field/offline-collection.html#task-option", {
                id: f.id,
                title: U.html(f.title),
              }),
            )
            .join(""),
        }),
      );
    const groundForm = host.querySelector("form");
    if (groundForm)
      U.fillForm(
        groundForm,
        { date: new Date().toLocaleDateString("sv-SE"), quantity: 1 },
        { pointId: task.points },
      );
    const form = groundForm?.elements;
    let lastTrackFix = null;
    const showDistance = () => {
      if (form)
        host.querySelector("#kitdistance").textContent = pointDistance(
          task.points,
          form.pointId.value,
          lastTrackFix || fix,
        );
    };
    if (form) form.pointId.addEventListener("change", showDistance);
    showDistance();
    const trackState = host.querySelector("#trackstate");
    async function saveTrack(source) {
      if (!trackKey) trackKey = uid();
      await record("queue", "put", {
        key: trackKey,
        owner,
        body: {
          ...common(),
          kind: "track",
          title: task.row.title + " · " + source,
          source,
          points: track.slice(),
        },
      });
      map.update({ actual: coords() });
      trackState.textContent = source + " · " + track.length + " 个点";
      await listQueue();
    }
    host.querySelector("#kitgps").onclick = () =>
      U.safe(async () => {
        const next = await locate();
        if (!host.contains(trackState)) return;
        lastTrackFix = null;
        fix = next;
        showDistance();
        if (form) {
          form.longitude.value = fix.longitude;
          form.latitude.value = fix.latitude;
          form.locationSource.value = fix.source;
        }
        map.update({
          points: [
            ...pins,
            {
              xy: [fix.longitude, fix.latitude],
              label: "设备位置",
              color: "#286e97",
            },
          ],
        });
        trackState.textContent =
          fix.source + " · 精度 " + Math.round(fix.accuracy) + " 米 · " + U.date(fix.time);
      });
    host.querySelector("#kitstart").onclick = () => {
      if (active) return;
      active = true;
      track = [];
      trackKey = uid();
      host.querySelector("#kitstart").disabled = true;
      host.querySelector("#kitstop").disabled = false;
      const generation = ++serial;
      const sample = async () => {
        try {
          const p = await locate();
          if (generation !== serial) return;
          lastTrackFix = p;
          showDistance();
          track.push(p);
          await saveTrack(track.some((f) => f.source !== "GPS") ? "测试模拟" : "设备定位");
        } catch (e) {
          if (generation === serial) trackState.textContent = e.message;
        }
        if (generation === serial && track.length < 5000) timer = setTimeout(sample, 5000);
      };
      sample();
    };
    host.querySelector("#kitstop").onclick = () => {
      stop();
      host.querySelector("#kitstart").disabled = false;
      host.querySelector("#kitstop").disabled = true;
      trackState.textContent = "本段已结束 · " + track.length + " 个点";
    };
    host.querySelector("#trackfile").onchange = (e) =>
      U.safe(async () => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 4 * 1024 * 1024) throw Error("轨迹文件上限为4 MiB");
        if (active) throw Error("请先结束连续轨迹");
        track = readTrack(f.name, await f.text());
        trackKey = uid();
        await saveTrack(f.name.toLowerCase().endsWith(".gpx") ? "GPX" : "GeoJSON");
        map.update({ actual: coords() }, true);
      });
    if (form) {
      for (const input of [form.longitude, form.latitude])
        input.oninput = () => (form.locationSource.value = "手工");
      U.submit(host.querySelector("form"), async (v) => {
        const files = Array.from(form.media.files);
        if (files.some((f) => f.size > 12 * 1024 * 1024))
          throw Error("单个附件不能超过12 MiB");
        await record("queue", "put", {
          key: uid(),
          owner,
          files,
          body: { ...v, ...common(), kind: "observation", draft: true, fix },
        });
        await listQueue();
        status("草稿和附件已保存在本机。联网后可补传至工作台继续核验。");
      });
    }
  }
  choose();
  await listQueue();
  el("kitstatus").textContent = pack
    ? "上次保存 " + U.date(pack.at)
    : "首次使用时请先下载任务。";
}
