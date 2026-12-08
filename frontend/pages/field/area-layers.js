import { apiGet } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { go, html as h, item, option, safe, url } from "../../ui.js";
import { mapView } from "./map-controls.js";

export async function areaLayers(host, areas, initial) {
  host.innerHTML = renderTemplate("pages/field/area-layers.html#area-selector");
  const picker = host.querySelector("[data-area]"),
    panel = host.querySelector("[data-layers]");
  areas.forEach((a) => picker.add(option(a.title, a.id, false, a.id === initial)));
  let serial = 0;
  async function load() {
    const request = ++serial;
    panel.textContent = "正在读取区域任务和样本…";
    // 把选中的作业区 id 交给 SurveyQueryController.areaMap → Reports.areaMap。
    // area、zones、tasks 和 layers 分别用于边界、分区、任务和地图要素。
    const { area, zones, tasks, layers } = await apiGet(
      "/api/areas/" + Number(picker.value) + "/map",
    );
    if (request !== serial || !panel.isConnected) return;
    panel.innerHTML = renderTemplate("pages/field/area-layers.html#zone-selector");
    const zone = panel.querySelector("[data-zone]");
    zones.forEach((z) => zone.add(option(z.title, z.id)));
    function draw() {
      const selected = Number(zone.value);
      const records = layers.filter((r) => !selected || r.zoneId === selected);
      const visibleTasks = tasks.filter((t) => !selected || t.details.zoneId == selected);
      const points = records.filter(
        (r) => r.kind === "point" && r.longitude != null && r.latitude != null,
      );
      mapView(panel.querySelector("[data-map]"), {
        areas: [
          { name: area.title, geometry: area.details.boundary },
          ...zones
            .filter((z) => !selected || z.id === selected)
            .map((z) => ({
              name: z.title,
              geometry: z.details.boundary,
              pick: () => {
                zone.value = z.id;
                draw();
              },
            })),
        ],
        points: points.map((p) => ({
          xy: [+p.longitude, +p.latitude],
          label: p.title + " · 计划 v" + p.version,
          pick: () => go("item/" + p.id, { space: "work" }),
        })),
      });
      const samples = records.filter((x) => x.kind === "sample");
      const section = (name, links) =>
        renderTemplate("pages/field/area-layers.html#layer-links", {
          name,
          length: links.length,
          links: links.join(" ") || "暂无记录",
        });
      panel.querySelector("[data-records]").innerHTML =
        section(
          "区内任务",
          visibleTasks.map((t) => item(t.id, t.title + " · " + t.state)),
        ) +
        section(
          "计划点",
          points.map((p) => item(p.id, p.title + " · v" + p.version)),
        ) +
        section(
          "关联样本",
          samples.map((s) => item(s.id, s.title + " · 任务 #" + s.taskId)),
        ) +
        renderTemplate("pages/field/area-layers.html#area-tasks", {
          href: h(url("list/task", { areaId: area.id, space: "work" })),
        });
    }
    zone.onchange = draw;
    draw();
  }
  picker.onchange = () => safe(load);
  await load();
}
