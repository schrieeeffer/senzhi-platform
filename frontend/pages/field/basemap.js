let current;
let pending;
export function basemap() {
  if (!pending) {
    // SurveyQueryController.basemap 返回底图 JSON。features 中的几何数据交给 drawGeography，
    // 来源信息供地图署名使用。
    pending = fetch("/api/map/basemap")
      .then(async (response) => {
        if (!response.ok) throw Error("无法读取底图");
        const map = await response.json();
        if (!Array.isArray(map.features)) throw Error("底图格式无效");
        current = map;
        return map;
      })
      .catch((error) => {
        pending = null;
        throw error;
      });
  }
  return pending;
}
const palette = {
  land: ["#e9edda", "#aabca5"],
  district: ["none", "#9fae94"],
  park: ["#d0e0bd", "none"],
  building: ["#dbd9cd", "#c5c2b8"],
  water: ["#afd2d7", "#9bbec3"],
  river: ["none", "#9fc7d1"],
  road: ["none", "#faf8ed"],
  major: ["none", "#d4b58a"],
};
export function drawGeography(view, px, el, width, height) {
  if (!current) return;
  const x = view.w / 2,
    y = view.h / 2,
    paths = {},
    labels = [],
    used = new Set();
  for (const [type, name, box, coords] of current.features) {
    if (
      box[0] > view.x + x ||
      box[2] < view.x - x ||
      box[1] > view.y + y ||
      box[3] < view.y - y ||
      (type === "building" && view.w > 0.06) ||
      (type === "road" && view.w > 0.25)
    )
      continue;
    if (type !== "place") {
      const line = coords
        .map((p) => {
          const c = px(p);
          return c[0].toFixed(1) + " " + c[1].toFixed(1);
        })
        .join("L");
      if (!paths[type]) paths[type] = [];
      paths[type].push(
        "M" + line + (!["major", "road", "river", "district"].includes(type) ? "Z" : ""),
      );
    }
    if (
      name &&
      (type === "place" || (view.w < 0.12 && ["major", "park", "water"].includes(type))) &&
      !used.has(name)
    ) {
      const p = px(coords[Math.floor(coords.length / 2)]);
      if (
        p[0] > 5 &&
        p[0] < width - 42 &&
        p[1] > 18 &&
        p[1] < height - 17 &&
        labels.every((l) => Math.abs(l[0] - p[0]) > 80 || Math.abs(l[1] - p[1]) > 18)
      ) {
        labels.push([...p, name]);
        used.add(name);
      }
    }
  }
  for (const [type, [fill, stroke]] of Object.entries(palette))
    if (paths[type])
      el("path", {
        d: paths[type].join(""),
        fill,
        stroke,
        "stroke-width": type === "major" ? 2 : 1,
        "pointer-events": "none",
      });
  for (const [x, y, name] of labels) el("text", { x, y, class: "geoname" }, name);
}
