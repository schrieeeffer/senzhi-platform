import { renderTemplate } from "../../templates.js";
import { basemap, drawGeography } from "./basemap.js";
import { btn, toast } from "../../ui.js";
const NS = "http://www.w3.org/2000/svg";
// Same WGS84 great-circle distance and earth radius as Geo.distance on the server.
export function pointDistance(points, id, fix) {
  const point = points.find((p) => String(p.id) === String(id));
  if (!point) return "请选择计划点";
  if (!fix) return "获取定位后显示到 " + point.title + " 的距离";
  const rad = Math.PI / 180,
    target = point.details;
  const lat = fix.latitude * rad,
    dest = target.latitude * rad;
  const a =
    Math.sin((dest - lat) / 2) ** 2 +
    Math.cos(lat) *
      Math.cos(dest) *
      Math.sin(((target.longitude - fix.longitude) * rad) / 2) ** 2;
  const meters = 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, a)));
  return (
    (fix.source === "测试模拟" ? "模拟位置" : "设备位置") +
    "距 " +
    point.title +
    " " +
    Math.round(meters) +
    " 米 · 到达半径 " +
    (target.radius || 80) +
    " 米"
  );
}
export function vertices(shape) {
  if (!shape) return [];
  if (shape.type === "圆形") {
    const c = shape.center || [0, 0],
      r = +shape.radius || 1;
    return Array.from({ length: 72 }, (_, i) => [
      c[0] +
        (Math.cos((i * Math.PI) / 36) * r) / (111320 * Math.cos((c[1] * Math.PI) / 180)),
      c[1] + (Math.sin((i * Math.PI) / 36) * r) / 111320,
    ]);
  }
  const p = shape.points || [];
  if (shape.type === "矩形" && p.length === 2)
    return [p[0], [p[1][0], p[0][1]], p[1], [p[0][0], p[1][1]]];
  return p;
}
export function mapView(host, options = {}) {
  let view = null,
    drag = null,
    original = null;
  let W = 760,
    H = 320;
  host.innerHTML = renderTemplate("pages/field/map-controls.html#map-canvas");
  const svg = host.querySelector("svg"),
    bar = host.querySelector(".maptools");
  function coords() {
    return [
      ...(options.areas || []).flatMap((a) => vertices(a.geometry)),
      ...(options.points || []).map((p) => p.xy),
      ...(options.route || []),
      ...(options.actual || []),
    ].filter((p) => p && Number.isFinite(+p[0]) && Number.isFinite(+p[1]));
  }
  function measure() {
    const w = svg.clientWidth,
      h = svg.clientHeight;
    if (!w || !h || (W === w && H === h)) return false;
    W = w;
    H = h;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    return true;
  }
  function latitudeRatio(latitude) {
    return (H / W) * Math.max(0.05, Math.cos((latitude * Math.PI) / 180));
  }
  function fit() {
    const all = coords();
    if (!all.length) all.push(options.center || [116.31, 40.05]);
    const x = all.map((p) => +p[0]),
      y = all.map((p) => +p[1]);
    const left = Math.min(...x),
      right = Math.max(...x),
      bottom = Math.min(...y),
      top = Math.max(...y);
    const latitude = (top + bottom) / 2;
    const ratio = latitudeRatio(latitude);
    const width = Math.max(
      options.minWidth || 0.006,
      (right - left) * 1.25,
      ((top - bottom) * 1.25) / ratio,
    );
    view = {
      x: (left + right) / 2,
      y: latitude,
      w: width,
      h: width * ratio,
    };
    draw();
  }
  const px = (c) => [
    ((c[0] - view.x) * W) / view.w + W / 2,
    ((view.y - c[1]) * H) / view.h + H / 2,
  ];
  const where = (e) => {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const lonlat = (p) => [
    +(view.x + (p[0] / W - 0.5) * view.w).toFixed(6),
    +(view.y - (p[1] / H - 0.5) * view.h).toFixed(6),
  ];
  function el(tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    svg.append(e);
    return e;
  }
  function draw() {
    svg.textContent = "";
    drawGeography(view, px, el, W, H);
    for (let i = 0; i <= 8; i++) {
      const x = (i * W) / 8;
      el("line", {
        x1: x,
        x2: x,
        y1: 0,
        y2: H,
        stroke: "#889f96",
        opacity: 0.35,
        "stroke-dasharray": "4 4",
      });
      if (i % 2 === 1)
        el("text", { x: x + 3, y: H - 5 }, lonlat([x, 0])[0].toFixed(3) + "°");
    }
    for (let i = 0; i < 5; i++) {
      const y = ((i + 0.25) * H) / 5;
      el("line", {
        x1: 0,
        x2: W,
        y1: y,
        y2: y,
        stroke: "#889f96",
        opacity: 0.35,
        "stroke-dasharray": "4 4",
      });
      el("text", { x: 3, y: y - 3 }, lonlat([0, y])[1].toFixed(3) + "°");
    }
    (options.areas || []).forEach((a, i) => {
      const pts = vertices(a.geometry).map(px);
      if (!pts.length) return;
      const g = el("polygon", {
        points: pts.map((p) => p.join(",")).join(" "),
        fill: ["#8fba94", "#8cb8bb", "#ceb775"][i % 3],
        "fill-opacity": ".42",
        stroke: "#42785c",
        "stroke-width": 2,
      });
      const tt = document.createElementNS(NS, "title");
      tt.textContent = a.name || a.title || "作业区";
      g.append(tt);
      if (a.pick) {
        g.style.cursor = "pointer";
        g.onpointerdown = (e) => e.stopPropagation();
        g.onclick = (e) => {
          e.stopPropagation();
          a.pick();
        };
      }
    });
    const route = options.route || [];
    if (route.length > 1)
      el("polyline", {
        points: route.map((p) => px(p).join(",")).join(" "),
        fill: "none",
        stroke: "#95662d",
        "stroke-width": 3,
        "stroke-dasharray": "7 4",
      });
    if (options.actual?.length > 1)
      el("polyline", {
        points: options.actual.map((p) => px(p).join(",")).join(" "),
        fill: "none",
        stroke: "#2073a2",
        "stroke-width": 3,
      });
    (options.points || []).forEach((p, i) => {
      if (!p.xy) return;
      const [x, y] = px(p.xy);
      const c = el("circle", {
        cx: x,
        cy: y,
        r: p.edit ? 7 : 6,
        fill: p.color || "#236446",
        stroke: "white",
        "stroke-width": 2,
      });
      const t = document.createElementNS(NS, "title");
      t.textContent = (p.label || "") + " " + p.xy.join(", ");
      c.append(t);
      if (p.label) el("text", { x: x + 8, y: y - 7 }, p.label);
      c.onpointerdown = (e) => {
        e.stopPropagation();
        if (p.edit) {
          drag = { point: p, x: e.clientX, y: e.clientY };
          svg.setPointerCapture(e.pointerId);
        } else if (p.pick) p.pick();
        else toast(t.textContent);
      };
    });
  }
  svg.onpointerdown = (e) => {
    drag = { pan: true, x: e.clientX, y: e.clientY };
    original = { ...view };
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = (e) => {
    if (!drag) return;
    if (drag.point) {
      drag.point.xy = lonlat(where(e));
      draw();
    } else {
      const rect = svg.getBoundingClientRect();
      view.x = original.x - ((e.clientX - drag.x) / rect.width) * view.w;
      view.y = original.y + ((e.clientY - drag.y) / rect.height) * view.h;
      draw();
    }
  };
  svg.onpointerup = (e) => {
    if (!drag) return;
    const p = drag;
    drag = null;
    if (p.point) {
      p.point.edit(lonlat(where(e)));
      return;
    }
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4 && options.pick)
      options.pick(lonlat(where(e)));
  };
  svg.onpointercancel = () => (drag = null);
  function zoom(k) {
    if (view.w * k < 0.0003 || view.w * k > 360) return;
    view.w *= k;
    view.h *= k;
    draw();
  }
  bar.append(
    btn("放大", () => zoom(0.65)),
    btn("缩小", () => zoom(1.5)),
    btn("全域", fit),
  );
  const lab = document.createElement("small");
  lab.textContent = "WGS84 · 可拖动平移";
  bar.append(lab);
  const credit = document.createElement("div");
  credit.className = "map-credits";
  bar.after(credit);
  measure();
  fit();
  if (window.ResizeObserver) {
    const resize = new ResizeObserver(() => {
      if (!svg.isConnected) resize.disconnect();
      else if (measure()) fit();
    });
    resize.observe(svg);
  }
  basemap()
    .then((map) => {
      credit.textContent = map.attribution || "";
      if (!map.attribution && Array.isArray(map.sources)) {
        for (const [name, url] of map.sources) {
          if (credit.hasChildNodes()) credit.append(" · ");
          if (/^https?:\/\//i.test(url)) {
            const link = document.createElement("a");
            link.textContent = name;
            link.href = url;
            link.rel = "noreferrer";
            link.target = "_blank";
            credit.append(link);
          } else {
            credit.append(String(name));
          }
        }
      }
      if (host.isConnected) draw();
    })
    .catch((e) => {
      credit.append(" · " + e.message);
    });
  return {
    update(o, refit = false) {
      Object.assign(options, o);
      if (refit) fit();
      else draw();
    },
    focus(c, w) {
      view.x = c[0];
      view.y = c[1];
      view.w = w;
      view.h = w * latitudeRatio(c[1]);
      draw();
    },
    fit,
  };
}
export function boundaryEditor(host, initial = {}, base = null) {
  let shape = initial.boundary || { type: "矩形", points: [] },
    center = [Number(initial.longitude) || 116.31, Number(initial.latitude) || 40.05],
    mode = "顶点",
    map;
  host.innerHTML = renderTemplate("pages/field/map-controls.html#boundary-editor");
  const type = host.querySelector("[data-shape]"),
    radius = host.querySelector("[data-radius] input"),
    vals = host.querySelector("[data-values]");
  type.value = shape.type;
  radius.value = shape.radius || 250;
  function render(refit = false) {
    host.querySelector("[data-radius]").hidden = shape.type !== "圆形";
    if (shape.type === "圆形") shape = { type: "圆形", center, radius: +radius.value };
    let points = [
      {
        xy: center,
        label: "中心",
        color: "#a15d29",
        edit: (c) => {
          center = c;
          render();
        },
      },
    ];
    (shape.points || []).forEach((p, i) =>
      points.push({
        xy: p,
        label: "顶点 " + (i + 1),
        edit: (c) => {
          shape.points[i] = c;
          render();
        },
      }),
    );
    const areas = base ? [{ geometry: base, name: "父区域" }] : [];
    areas.push({ geometry: shape, name: "当前边界" });
    const o = {
      areas,
      points,
      center,
      pick: (c) => {
        if (mode === "中心点" || shape.type === "圆形") center = c;
        else {
          if (shape.type === "矩形" && shape.points.length === 2) shape.points = [];
          shape.points.push(c);
          if (shape.points.length > 1) {
            const ps = shape.points;
            center = [0, 1].map(
              (k) =>
                +(
                  (Math.min(...ps.map((v) => v[k])) + Math.max(...ps.map((v) => v[k]))) /
                  2
                ).toFixed(6),
            );
          }
        }
        render();
      },
    };
    if (!map) map = mapView(host.querySelector("[data-map]"), o);
    else map.update(o, refit);
    vals.innerHTML =
      [["中心", center], ...(shape.points || []).map((p, i) => ["顶点 " + (i + 1), p])]
        .map(([l, p], i) =>
          renderTemplate("pages/field/map-controls.html#coordinate-row", {
            pointLabel: l,
            pointIndex: i,
            longitude: p[0],

            latitude: p[1],
          }),
        )
        .join("") +
      (shape.type !== "圆形"
        ? renderTemplate("pages/field/map-controls.html#add-vertex")
        : "");
    vals.querySelectorAll("input").forEach(
      (el) =>
        (el.onchange = () => {
          (+el.dataset.i === 0 ? center : shape.points[+el.dataset.i - 1])[+el.dataset.k] =
            +el.value;
          render(true);
        }),
    );
    let add = vals.querySelector("[data-add]");
    if (add)
      add.onclick = () => {
        if (shape.type === "矩形" && shape.points.length >= 2)
          return toast("矩形只需两个对角点");
        shape.points.push([
          center[0] + 0.001 * (shape.points.length + 1),
          center[1] + 0.001,
        ]);
        render(true);
      };
  }
  type.onchange = () => {
    shape = { type: type.value, points: [] };
    render();
  };
  radius.onchange = () => render();
  host.querySelector("[data-mode]").onchange = (e) => (mode = e.target.value);
  host.querySelector("[data-undo]").onclick = () => {
    if (shape.points) shape.points.pop();
    render();
  };
  host.querySelector("[data-reset]").onclick = () => {
    shape = { type: type.value, points: [] };
    render();
  };
  host.querySelector("[data-gps]").onclick = () =>
    locate()
      .then((f) => {
        center = [f.longitude, f.latitude];
        render(true);
      })
      .catch((e) => toast(e.message, true));
  render();
  return {
    get: () => ({ boundary: shape, longitude: center[0], latitude: center[1] }),
    setBoundary(b) {
      shape = JSON.parse(JSON.stringify(b));
      type.value = shape.type;
      const pts = vertices(shape);
      if (pts.length)
        center =
          shape.center ||
          [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / pts.length);
      if (shape.radius) radius.value = shape.radius;
      render(true);
    },
    base: (b) => {
      base = b;
      const pts = vertices(b);
      if (pts.length)
        center = pts.reduce(
          (v, p) => [v[0] + p[0] / pts.length, v[1] + p[1] / pts.length],
          [0, 0],
        );
      render(true);
    },
  };
}
export function locate() {
  if (window.SenzhiDevice && window.SenzhiDevice.locate)
    return new Promise((resolve, reject) => {
      let timer = setTimeout(() => {
        window.senzhiLocation = null;
        reject(Error("定位超时，可手工补位并说明原因"));
      }, 22000);
      // 安卓的 MainActivity 将定位结果交回此函数。成功时读取经度、纬度、精度和时间作为本次 fix，
      // 有 error 时交给页面提示。
      window.senzhiLocation = (v) => {
        clearTimeout(timer);
        window.senzhiLocation = null;
        v.error ? reject(Error(v.error)) : resolve(v);
      };
      // 调用 WebView 注册的 SenzhiDevice，由 MainActivity.Device.locate 请求手机定位。
      // 网页端使用下方的浏览器定位接口。
      window.SenzhiDevice.locate();
    });
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext)
      return reject(
        Error(
          "此 HTTP 页面无法申请浏览器定位。请使用安卓 App 获取设备位置，或在电脑通过本机定位入口登录；也可在地图选点。",
        ),
      );
    if (!navigator.geolocation)
      return reject(Error("当前环境无法访问定位，请使用安卓 App 或手工补位"));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          longitude: p.coords.longitude,
          latitude: p.coords.latitude,
          accuracy: p.coords.accuracy,
          time: new Date(p.timestamp).toISOString(),
          source: "GPS",
        }),
      (e) =>
        reject(
          Error(
            e.code === 1
              ? "定位权限未开启。可在 App 允许权限，或手工补位并说明原因。"
              : "未取得定位，请刷新或手工补位。",
          ),
        ),
      { enableHighAccuracy: true, timeout: 14000, maximumAge: 0 },
    );
  });
}
