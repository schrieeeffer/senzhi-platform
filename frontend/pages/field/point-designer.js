import { apiPost } from "../../api.js";
import { mapView, boundaryEditor } from "./map-controls.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { html as h } from "../../ui.js";

export function pointDesigner(host, areaSelect, zoneSelect, categorySelect, model, ch) {
  let points = (model.points || []).map((p) => ({ ...p })),
    route = (model.route || []).map((p) => p.slice()),
    launch = model.launch || null,
    mode = "走查点",
    map;
  host.innerHTML = renderTemplate("pages/field/point-designer.html#route-map-toolbar");
  const scopeHost = host.querySelector("[data-scope]"),
    scopeFlag = host.querySelector("[data-use-scope]"),
    surveyHost = host.querySelector("[data-survey]");
  const scopeEditor = boundaryEditor(scopeHost, {
    boundary: model.executionBoundary,
  });
  scopeHost.querySelector("h2").textContent = "任务执行边界";
  scopeFlag.checked = Boolean(model.executionBoundary);
  scopeHost.hidden = !scopeFlag.checked;
  scopeFlag.onchange = () => (scopeHost.hidden = !scopeFlag.checked);
  const toggleSurvey = () => {
    surveyHost.hidden = categorySelect.value !== "无人机巡查";
  };
  categorySelect.addEventListener("change", toggleSurvey);
  toggleSurvey();
  let polygon = boundaryEditor(surveyHost, { boundary: model.survey });
  host.querySelector("[data-survey] h2").textContent = "无人机普查范围";
  const auto = document.createElement("div");
  auto.className = "panel";
  auto.innerHTML = renderTemplate("pages/field/point-designer.html#transect-controls");
  surveyHost.append(auto);
  auto.querySelector("button").onclick = () =>
    U.safe(async () => {
      const chosen = polygon.get().boundary,
        fallback = scopeFlag.checked
          ? scopeEditor.get().boundary
          : region()?.details.boundary;
      const valid = chosen.type === "圆形" || chosen.points?.length >= 2;
      const boundary = valid ? chosen : fallback;
      if (!boundary) throw Error("请先选择作业区并划定普查范围");
      if (!valid) polygon.setBoundary(boundary);
      // areaId 和 boundary 交给 FieldExtensions.transects 校验范围。
      // SurveyRoutes.design 用 spacing、heading、optimize 生成样线。
      // 返回的 route 画在地图上，heading、meters 显示方向和预计长度。保存任务时才随计划提交。
      const data = await apiPost("/api/field/transects", {
        areaId: areaSelect.value,
        boundary,
        spacing: auto.querySelector("[data-spacing]").value,
        heading: auto.querySelector("[data-heading]").value,
        optimize: auto.querySelector("[data-opt]").checked,
      });
      route = data.route;
      update(true);
      auto.querySelector("output").textContent =
        "生成 " +
        route.length +
        " 个顶点 · 方向 " +
        data.heading +
        "° · 预计 " +
        data.meters +
        " 米";
    });
  function region() {
    return (
      ch.zones.find((z) => z.id === +zoneSelect.value) ||
      ch.areas.find((z) => z.id === +areaSelect.value)
    );
  }
  function update(fit = false) {
    let regionData = region(),
      pts = points.map((p, i) => ({
        xy: [+p.longitude, +p.latitude],
        label: p.name,
        edit: (xy) => {
          p.longitude = xy[0];
          p.latitude = xy[1];
          update();
        },
      }));
    route.forEach((p, i) =>
      pts.push({
        xy: p,
        label: "样线 " + (i + 1),
        color: "#96702f",
        edit: (c) => {
          route[i] = c;
          update();
        },
      }),
    );
    if (launch)
      pts.push({
        xy: launch,
        label: "起降点",
        color: "#944c2f",
        edit: (c) => {
          launch = c;
          update();
        },
      });
    const opt = {
      areas: regionData
        ? [{ name: regionData.title, geometry: regionData.details.boundary }]
        : [],
      points: pts,
      route,
      pick: add,
    };
    if (!map) map = mapView(host.querySelector("[data-map]"), opt);
    else map.update(opt, fit);
    const box = host.querySelector("[data-rows]");
    box.innerHTML =
      points
        .map((p, i) =>
          renderTemplate("pages/field/point-designer.html#survey-point", {
            i,
            name: h(p.name),
            items: ["longitude", "latitude", "radius", "photos"]
              .map((k, n) =>
                renderTemplate("pages/field/point-designer.html#point-type-option", {
                  items: ["经度", "纬度", "半径 m", "最少照片"][n],
                  k,
                  p: h(p[k]),
                }),
              )
              .join(""),
            required: p.required ? "checked" : "",
            note: h(p.note || ""),
          }),
        )
        .join("") +
      (launch ? [["起降点", launch, -1]] : [])
        .concat(route.map((xy, i) => ["样线 " + (i + 1), xy, i]))
        .map(([name, xy, i]) =>
          renderTemplate("pages/field/point-designer.html#flight-point", {
            i,
            name,
            items: [0, 1]
              .map((k) =>
                renderTemplate("pages/field/point-designer.html#flight-point-type-option", {
                  items: ["经度", "纬度"][k],
                  k,
                  xy: xy[k],
                }),
              )
              .join(""),
          }),
        )
        .join("");
    box.querySelectorAll("[data-index] input").forEach(
      (e) =>
        (e.onchange = () => {
          points[+e.closest("[data-index]").dataset.index][e.dataset.key] =
            e.type === "checkbox" ? e.checked : e.type === "number" ? +e.value : e.value;
          update(true);
        }),
    );
    box.querySelectorAll("[data-route] input").forEach(
      (e) =>
        (e.onchange = () => {
          let i = +e.closest("[data-route]").dataset.route;
          (i < 0 ? launch : route[i])[+e.dataset.coordinate] = +e.value;
          update(true);
        }),
    );
  }
  function add(p) {
    if (mode === "起降点") launch = p;
    else if (mode === "样线点") route.push(p);
    else
      points.push({
        name: "A" + String(points.length + 1).padStart(2, "0"),
        longitude: p[0],
        latitude: p[1],
        radius: 80,
        photos: 1,
        required: true,
      });
    update();
  }
  host.querySelector("[data-mode]").onchange = (e) => (mode = e.target.value);
  host.querySelector("[data-add]").onclick = () => {
    const r = region();
    add(r ? [+r.details.longitude, +r.details.latitude] : [116.31, 40.05]);
  };
  host.querySelector("[data-undo]").onclick = () => {
    if (mode === "起降点") launch = null;
    else if (mode === "样线点") route.pop();
    else points.pop();
    update();
  };
  function regionChanged() {
    update(true);
    if (region()) {
      polygon.base(region().details.boundary);
      scopeEditor.base(region().details.boundary);
    }
  }
  areaSelect.addEventListener("change", regionChanged);
  zoneSelect.addEventListener("change", regionChanged);
  update(true);
  return () => ({
    points,
    route,
    launch,
    survey: categorySelect.value === "无人机巡查" ? polygon.get().boundary : null,
    executionBoundary: scopeFlag.checked ? scopeEditor.get().boundary : null,
  });
}
