import { apiGet, apiPost } from "../../api.js";
import { uploader } from "../../components/file-upload.js";
import { bindSpeciesSearch } from "../atlas/species-search.js";
import { mapView, boundaryEditor, locate, pointDistance } from "../field/map-controls.js";
import { pointDesigner } from "../field/point-designer.js";
import { loadTemplateFile, renderTemplate, templateElement } from "../../templates.js";
import * as U from "../../ui.js";
import { html as h, go, head, setRoot, submit, toast } from "../../ui.js";

// 从 #new/task 找调查任务输入框，先看下表中 task 对应的 pages/field/forms/task.html。
// 表单外框及保存按钮在 record-editor.html，提交时本脚本再合并附件编号和地图点位。
const editorForms = new Map([
  ["question", "pages/expert/forms/question.html#fields"],
  ["expertApplication", "pages/expert/forms/expert-application.html#fields"],
  ["suggestion", "pages/atlas/forms/suggestion.html#fields"],
  ["sample", "pages/identify/forms/sample.html#fields"],
  ["relation", "pages/atlas/forms/relation.html#fields"],
  ["setting", "pages/admin/forms/setting.html#fields"],
  ["article", "pages/admin/forms/article.html#fields"],
  ["species", "pages/atlas/forms/species.html#fields"],
  ["taxon", "pages/atlas/forms/taxon.html#fields"],
  ["project", "pages/field/forms/project.html#fields"],
  ["area", "pages/field/forms/area.html#fields"],
  ["zone", "pages/field/forms/zone.html#fields"],
  ["task", "pages/field/forms/task.html#fields"],
  ["flight", "pages/field/forms/flight.html#fields"],
  ["individual", "pages/identify/forms/individual.html#fields"],
  ["observation", "pages/observations/forms/observation.html#fields"],
  ["default", "pages/editor/forms/default.html#fields"],
]);

export async function editor(kind, routeParams, renderId, existingRecord = null) {
  if (!U.who.id) {
    U.login();
    return;
  }
  // WorkspaceController.choices 按当前身份提供单位、项目、作业区、作业人员和物种等选项。
  // 表单用这些数据生成选项，显示名称并保存选中的 id。
  const choices = await U.choices();
  let origin = null,
    task = null;
  if (routeParams.identifyId)
    // 从识别结果新建观察时，identifyId 交给 RecordController.detail。取 row 作为来源，回填物种与附件。
    origin = (await apiGet("/api/item/" + Number(routeParams.identifyId))).row;
  // 从任务页新建时，taskId 交给 RecordController.detail → RecordDetails.read，
  // 表单用任务及计划点配置现场采集。
  if (routeParams.taskId) task = await apiGet("/api/item/" + Number(routeParams.taskId));
  if (existingRecord && existingRecord.taskId && !task)
    // 编辑已有观察时用原记录的 taskId 读取同一份任务详情，供点位选择和位置核对。
    task = await apiGet("/api/item/" + existingRecord.taskId);
  if (renderId !== U.epoch) return;
  const key = existingRecord ? "编辑" : "新建",
    defaults = {
      ...(existingRecord || {}),
      ...((existingRecord || {}).details || {}),
      ...routeParams,
    };
  if (existingRecord && existingRecord.parentId && kind === "task")
    defaults.projectId = existingRecord.parentId;
  const formTemplate = editorForms.get(kind) ?? editorForms.get("default");
  await loadTemplateFile(formTemplate.split("#")[0]);
  if (renderId !== U.epoch) return;
  const upload = [
    "question",
    "expertApplication",
    "sample",
    "flight",
    "individual",
    "observation",
  ].includes(kind);
  const multi = ["question", "flight", "observation"].includes(kind);
  if (kind === "setting") {
    defaults.identifyEnabled = defaults.identifyEnabled !== false;
    defaults.chatEnabled = defaults.chatEnabled !== false;
  } else if (kind === "task") {
    defaults.category ||= "地面走查";
    defaults.accuracy ||= 80;
    defaults.audioMin ||= 0;
  } else if (kind === "observation") {
    defaults.date ||= new Date().toLocaleDateString("sv-SE");
    defaults.quantity ||= 1;
    defaults.speciesId ||= origin?.speciesId || "";
    defaults.pointId ||= existingRecord?.parentId;
  }
  setRoot(
    renderTemplate("pages/editor/record-editor.html#record-form", {
      heading: head(key + (U.names[kind] || kind)),
      formFields: renderTemplate(formTemplate),
      saveLabel: kind === "task" ? "保存任务草稿" : "保存",
    }),
  );
  const form = document.querySelector("#editform"),
    spatial = form.querySelector("#spatial");
  if (!task) form.querySelectorAll("[data-task-field]").forEach((label) => label.remove());
  if (existingRecord?.state === "需补正")
    form.querySelector("[data-draft-field]")?.remove();
  if (!U.role("SUPER")) form.querySelector("[data-unit-field]")?.remove();
  for (const select of form.querySelectorAll("select[data-choices]")) {
    const source = select.dataset.choices;
    const rows =
      source === "points"
        ? task?.points || []
        : source === "animals"
          ? choices.featured.filter((row) => row.category === "动物")
          : choices[source];
    for (const row of rows) select.add(U.option(row.title || row.name, row.id));
  }
  U.fillForm(form, defaults);
  if (kind === "project") {
    const host = templateElement("pages/field/forms/project.html#member-selection"),
      unit = form.elements.unitId,
      leader = form.elements.leaderId;
    const members = () => {
      const org = Number(unit?.value || U.who.unitId),
        leaders = choices.projectLeaders.filter((w) => w.unit_id === org);
      const preferred = Number(defaults.assigneeId || U.who.id);
      leader.textContent = "";
      leader.append(
        ...leaders.map((w) => U.option(w.name, String(w.id), false, w.id === preferred)),
      );
      host.innerHTML = renderTemplate("pages/editor/record-editor.html#project-members", {
        workers: choices.workers
          .filter((w) => w.unit_id === org)
          .map((w) =>
            renderTemplate("pages/editor/record-editor.html#worker-checkbox", {
              id: w.id,
              memberIds:
                !defaults.memberIds || defaults.memberIds.includes(w.id) ? "checked" : "",
              name: h(w.name),
            }),
          )
          .join(""),
      });
    };
    members();
    if (unit) unit.addEventListener("change", members);
    form.insertBefore(host, spatial);
  }
  form.querySelector("#cancel").onclick = () => history.back();
  let attachments,
    geometry,
    plan,
    fix = defaults.fix || null;
  if (kind === "observation" && task && form.elements.draft) {
    form.elements.draft.onchange = () => {
      form.elements.longitude.required = !form.elements.draft.checked;
      form.elements.latitude.required = !form.elements.draft.checked;
    };
  }
  if (form.elements.speciesId && form.elements.speciesId.tagName === "SELECT") {
    const opt = form.elements.speciesId;
    if (
      defaults.speciesId &&
      ![...opt.options].some((o) => +o.value === +defaults.speciesId)
    )
      opt.add(
        U.option(
          existingRecord?.speciesName || "物种 #" + defaults.speciesId,
          defaults.speciesId,
          true,
          true,
        ),
      );
    bindSpeciesSearch(opt);
  }
  if (upload)
    attachments = uploader(form.querySelector("#upload"), {
      multiple: multi,
      existing: existingRecord?.files?.length
        ? existingRecord.files
        : existingRecord?.assetId
          ? [existingRecord.assetId]
          : origin
            ? [origin.assetId]
            : [],
    });
  if (["area", "zone"].includes(kind)) {
    geometry = boundaryEditor(spatial, defaults);
    if (kind === "zone")
      form.elements.areaId.onchange = () => {
        const a = choices.areas.find((x) => +form.elements.areaId.value === x.id);
        if (a) geometry.base(a.details.boundary);
      };
  }
  if (kind === "task")
    plan = pointDesigner(
      spatial,
      form.elements.areaId,
      form.elements.zoneId,
      form.elements.category,
      defaults,
      choices,
    );
  if (kind === "observation" && task) {
    const t = task.row;
    spatial.innerHTML = renderTemplate("pages/editor/record-editor.html#location-controls");
    function showDistance() {
      spatial.querySelector("#pointdistance").textContent = pointDistance(
        task.points || [],
        form.elements.pointId.value,
        fix,
      );
    }
    form.elements.pointId.addEventListener("change", showDistance);
    showDistance();
    let map;
    function draw(fit = false) {
      let p = (task.points || []).map((x) => ({
        xy: [x.details.longitude, x.details.latitude],
        label: x.title,
      }));
      if (form.elements.longitude.value && form.elements.latitude.value)
        p.push({
          xy: [+form.elements.longitude.value, +form.elements.latitude.value],
          label: "采集位置",
          color: "#a45b2b",
          edit: pick,
        });
      const o = {
        points: p,
        areas: [{ name: t.title, geometry: t.details.boundary }],
        pick,
      };
      if (!map) map = mapView(spatial.querySelector("[data-map]"), o);
      else map.update(o, fit);
    }
    let polling,
      generation = 0;
    function stopTracking() {
      clearTimeout(polling);
      generation++;
    }
    window.addEventListener("hashchange", stopTracking, { once: true });
    function pick(xy) {
      stopTracking();
      form.elements.longitude.value = xy[0];
      form.elements.latitude.value = xy[1];
      form.elements.locationSource.value = "地图";
      draw();
    }
    ["longitude", "latitude"].forEach(
      (k) =>
        (form.elements[k].onchange = () => {
          stopTracking();
          form.elements.locationSource.value = "手工";
          draw(true);
        }),
    );
    const gpsButton = spatial.querySelector("#getfix");
    async function refreshFix(token, first) {
      let out = spatial.querySelector("#fixinfo");
      if (first) out.textContent = "正在定位…";
      gpsButton.disabled = true;
      try {
        const reading = await locate();
        if (!form.isConnected || token !== generation) return;
        fix = reading;
        showDistance();
        form.elements.longitude.value = fix.longitude;
        form.elements.latitude.value = fix.latitude;
        form.elements.locationSource.value = fix.source;
        out.textContent =
          fix.source + " · 精度 " + Math.round(fix.accuracy) + " 米 · " + U.date(fix.time);
        draw(first);
        polling = setTimeout(() => {
          if (form.isConnected && token === generation && !document.hidden)
            refreshFix(token, false);
        }, 10000);
      } catch (e) {
        if (form.isConnected && token === generation) out.textContent = e.message;
      } finally {
        gpsButton.disabled = false;
      }
    }
    form.elements.locationSource.addEventListener("change", stopTracking);
    gpsButton.onclick = () => {
      stopTracking();
      refreshFix(generation, true);
    };
    draw();
  }
  submit(form, async (v) => {
    // v 的键来自各业务 HTML 控件的 name。这里把字段和页面传入的关联编号合并，
    // 再补充成员、边界、计划点、附件 id 或定位信息。
    const body = { ...routeParams, ...v };
    if (kind === "project")
      body.memberIds = Array.from(
        form.querySelectorAll("[data-member]:checked"),
        (n) => +n.dataset.member,
      );
    if (existingRecord) body.version = existingRecord.version;
    if (geometry) Object.assign(body, geometry.get());
    if (plan) Object.assign(body, plan());
    if (attachments) {
      const files = attachments.get();
      body.files = files;
      body.assetId = files[0] || null;
    }
    if (kind === "observation" && task) {
      body.taskId = task.row.id;
      body.fix = fix;
      body.crs = "WGS84";
    }
    if (kind === "sample" && !body.assetId && existingRecord)
      body.assetId = existingRecord.assetId;
    // 新增物种和分类节点分别进入 AtlasController.createSpecies、createTaxon。
    // 其他新增记录进入 RecordController.create，已有记录按 id 进入 RecordController.edit。
    const path = existingRecord ? "/api/edit/" + existingRecord.id : "/api/create/" + kind;
    if (kind === "zone") {
      const { saveZone } = await import("../field/zone-overlap.js");
      // 分区字段先交 zone-overlap.js 的 saveZone。它将同一份 body 发送给 Java，
      // 并处理 Fieldwork.saveArea 返回的区域重叠信息。
      return saveZone(path, body);
    }
    // body 是上面组好的业务字段。Java 保存后返回记录，res.id 用于打开详情。
    // 分区通过 saveZone 单独处理边界重叠的确认。
    const res = await apiPost(path, body);
    toast("记录已保存");
    go("item/" + res.id);
  });
}
