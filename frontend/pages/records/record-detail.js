import { apiGet } from "../../api.js";
import { textblock } from "../../components/text-section.js";
import { detailNavigation } from "../../layout/navigation.js";
import { speciesDetail } from "../atlas/species-profile.js";
import { mapView } from "../field/map-controls.js";
import { catalogNote, specialistResult } from "../identify/result-card.js";
import { actions } from "./record-actions.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import {
  html as h,
  ext,
  nfmt as n,
  item,
  head,
  setRoot,
  go,
  url,
  kv,
  names,
  role,
} from "../../ui.js";

export async function showDetail(id, routeParams, renderId) {
  // 网址的 id 交给 RecordController.detail → RecordDetails.read。row.kind 决定走社区、物种档案或通用详情。
  // files、children、history 等供各区域渲染。
  const detail = await apiGet("/api/item/" + id);
  if (renderId !== U.epoch) return;
  const record = detail.row,
    attributes = record.details;
  detailNavigation(record);
  if (record.kind === "post" && (routeParams.space !== "work" || !role("ADMIN", "SUPER"))) {
    const { thread } = await import("../community/thread.js");
    return thread(id, routeParams, renderId);
  }
  if (record.kind === "species") return speciesDetail(detail, routeParams, renderId);
  const media = (asset, type) =>
    type === "音频" || record.category === "声音辨识"
      ? renderTemplate("pages/records/record-detail.html#audio-preview", {
          asset: Number(asset),
        })
      : renderTemplate("pages/records/record-detail.html#image-preview", {
          asset: Number(asset),
        });
  const keys = {
    mode: "调用模式",
    originalAnswer: "转交的智能回答",
    preferredExpert: "意向专家编号",
    source: "来源",
    error: "失败原因",
    finishedAt: "完成时间",
    date: "观察日期",
    habitat: "生境",
    quantity: "数量",
    locationLabel: "公开位置",
    tentative: "暂定物种",
    conclusion: "专家意见",
    verdict: "鉴定结论",
    expert: "处理专家",
    reason: "例外原因",
    distance: "距计划点（米）",
    inside: "位于范围内",
    verified: "自动核验通过",
    exceptionApproved: "例外已批准",
    returnReason: "退回原因",
    exceptionReason: "处理意见",
    planVersion: "计划版本",
    areaVersion: "区域版本",
    start: "开始",
    end: "结束",
    requirements: "材料要求",
    priority: "优先级",
    summary: "现场总结",
    locationSource: "位置来源",
    longitude: "经度",
    latitude: "纬度",
    accuracy: "精度要求（米）",
    individual: "样本库个体编号",
    count: "原始识别目标数",
    reviewedCount: "专家核定数量",
    correctedCount: "人工校正目标数",
    correctedBy: "校正人",
    pointCount: "轨迹点数",
    distanceMeters: "实测长度（米）",
    outsidePoints: "越界点数",
    meanDeviation: "平均偏离样线（米）",
    maxDeviation: "最大偏离样线（米）",
    similarity: "个体相似度",
    model: "推理模型",
    device: "推理设备",
    evidence: "画面依据",
    inferenceMs: "推理用时（毫秒）",
    generatedTokens: "生成词元数",
    trainingCount: "模型标注样本数",
    classes: "模型覆盖物种数",
    phenophase: "物候阶段",
    district: "地区",
    leader: "负责人",
    targets: "重点动植物",
    members: "成员",
    photoCount: "照片数",
    radius: "到达半径（米）",
    photos: "最低照片数",
    authority: "命名人",
  };
  const displayFields = Object.entries(keys)
    .filter(([k]) => attributes[k] !== undefined && attributes[k] !== null)
    .map(([k, l]) => [
      l,
      k === "source"
        ? ext(attributes[k], attributes[k])
        : h(
            typeof attributes[k] === "boolean"
              ? attributes[k]
                ? "是"
                : "否"
              : attributes[k],
          ),
    ]);
  if (attributes.flightId)
    displayFields.push(["关联架次", item(attributes.flightId, "查看架次")]);
  if (attributes.referenceId)
    displayFields.push(["原回答来源", item(attributes.referenceId, "查看引用条目")]);
  if (attributes.identifyId)
    displayFields.push(["机器识别", item(attributes.identifyId, "查看原始任务")]);
  if (attributes.fix)
    displayFields.push([
      "原始定位",
      h(
        attributes.fix.longitude +
          ", " +
          attributes.fix.latitude +
          " · " +
          attributes.fix.accuracy +
          " m · " +
          U.date(attributes.fix.time),
      ),
    ]);
  if (record.speciesId)
    displayFields.push([
      "关联物种",
      item(record.speciesId, record.speciesName || "物种档案"),
    ]);
  if (record.parentId)
    displayFields.push(["关联记录", item(record.parentId, "查看 #" + record.parentId)]);
  if (record.taskId) displayFields.push(["关联任务", item(record.taskId, "查看任务")]);
  if (record.assigneeId) displayFields.push(["受理 / 执行人", h(record.assigneeName)]);
  const children = detail.children || [];
  setRoot(
    renderTemplate("pages/records/record-detail.html#record-detail", {
      heading: head(names[record.kind] || record.kind),
      state: U.status(record.state),
      category: h(record.category),
      id: record.id,
      title: h(record.title),
      ownerName: h(record.ownerName),
      createdAt: h(U.date(record.createdAt)),
      description: textblock("记录说明", record.body),
      fieldValues: kv(displayFields),
      mediaPreview: record.assetId
        ? renderTemplate("pages/records/record-detail.html#media-preview", {
            media: media(record.assetId, record.category),
            correctedBoxes: (attributes.correctedBoxes || attributes.boxes || [])
              .map((b) =>
                renderTemplate("pages/records/record-detail.html#count-box", {
                  left: b[0] * 100,
                  top: b[1] * 100,
                  width: b[2] * 100,
                  height: b[3] * 100,
                }),
              )
              .join(""),
          })
        : "",
      fileInfo: detail.fileInfo
        ? renderTemplate("pages/records/record-detail.html#file-info", {
            filename: h(detail.fileInfo.filename),
            bytes: n(detail.fileInfo.bytes),
            ext: ext(detail.fileInfo.source, detail.fileInfo.credit),
          })
        : "",
      attachmentLinks: (detail.files || [])
        .filter((a) => a !== record.assetId)
        .map((a) =>
          renderTemplate("pages/records/record-detail.html#attachment-link", {
            attachmentId: a,
          }),
        )
        .join(""),
      candidates: attributes.candidates
        ? renderTemplate("pages/records/record-detail.html#recognition-result", {
            mode: attributes.mode === "模拟结果" ? "模拟候选结果" : "模型候选结果",
            candidates: attributes.candidates
              .map((c) =>
                renderTemplate("pages/records/record-detail.html#model-prediction", {
                  id: c.id ? item(c.id, c.name) : h(c.name),
                  model: attributes.model
                    ? "模型自评 "
                    : attributes.mode === "模拟结果"
                      ? "模拟分值 "
                      : "相似度 ",
                  score: h(c.score),
                  catalogNote: catalogNote(c),
                }),
              )
              .join(""),
          })
        : "",
      specialistResult: specialistResult(attributes),
      revisions: (detail.revisions || [])
        .map((v) => {
          const old = v.snapshot,
            facts = old.details;
          return renderTemplate("pages/records/record-detail.html#observation-revision", {
            version: h(v.version),
            reviewer: h(v.reviewer),
            time: h(U.date(v.time)),
            reason: h(v.reason),
            kv: kv([
              ["原观察", h(old.title)],
              ["原说明", h(old.body)],
              ["数量", h(facts.quantity)],
              ["生境", h(facts.habitat)],
              ["原计划版本", h(facts.planVersion)],
              ["原计划点", h(old.pointId)],
              ["附件编号", h(old.files.join("、"))],
            ]),
          });
        })
        .join(""),
      discussion: children.length
        ? renderTemplate("pages/records/record-detail.html#discussion", {
            children: children
              .map((c) =>
                renderTemplate("pages/records/record-detail.html#comment", {
                  ownerName: h(c.ownerName),
                  title: h(c.title),
                  body: h(c.body),
                  // 交流记录若有 assetId，点击时由 MediaController.file 返回该条消息或回复的附件。
                  assetId: c.assetId
                    ? renderTemplate("pages/records/record-detail.html#comment-attachment", {
                        href: h("/api/file/" + c.assetId),
                      })
                    : "",
                  createdAt: h(U.date(c.createdAt)),
                }),
              )
              .join(""),
          })
        : "",
      history: (detail.history || []).length
        ? renderTemplate("pages/records/record-detail.html#history", {
            history: detail.history
              .map((v) =>
                renderTemplate("pages/records/record-detail.html#history-entry", {
                  name: h(v.name),
                  roleIdentity: h(U.roleIdentity(v)),
                  prev_state: v.prev_state
                    ? h(v.prev_state) + " → " + h(v.next_state)
                    : v.action_name === "create"
                      ? "创建 · " + h(v.next_state)
                      : v.next_state === "成功"
                        ? "操作已完成"
                        : h(v.next_state),
                  note: h(v.note),
                  created_at: h(U.date(v.created_at)),
                }),
              )
              .join(""),
          })
        : "",
    }),
  );
  if (attributes.boundary || attributes.longitude != null || record.kind === "track") {
    let p = (detail.points || []).map((z) => ({
      xy: [+z.details.longitude, +z.details.latitude],
      label: z.title,
      pick: () => go("item/" + z.id),
    }));
    for (const pos of detail.positions || []) {
      const goTo = () => go("item/" + pos.id);
      p.push({
        xy: [pos.longitude, pos.latitude],
        label: pos.title + " · " + pos.source,
        color: "#ae6230",
        pick: goTo,
      });
      if (
        pos.fix &&
        (pos.fix.longitude !== pos.longitude || pos.fix.latitude !== pos.latitude)
      )
        p.push({
          xy: [pos.fix.longitude, pos.fix.latitude],
          label: "设备原始定位",
          color: "#536c9a",
          pick: goTo,
        });
    }
    if (attributes.longitude != null)
      p.push({ xy: [+attributes.longitude, +attributes.latitude], label: record.title });
    if (attributes.launch) p.push({ xy: attributes.launch, label: "起降点" });
    mapView(document.querySelector("#detailsmap"), {
      areas: [
        ...(attributes.areaBoundary
          ? [{ geometry: attributes.areaBoundary, name: "发布时作业区" }]
          : []),
        ...(attributes.zoneBoundary
          ? [{ geometry: attributes.zoneBoundary, name: "发布时分区" }]
          : []),
        ...(attributes.boundary
          ? [{ geometry: attributes.boundary, name: record.title }]
          : []),
        ...(attributes.survey ? [{ geometry: attributes.survey, name: "普查范围" }] : []),
      ],
      points: p,
      route:
        record.kind === "track" ? attributes.plannedRoute || [] : attributes.route || [],
      actual: record.kind === "track" ? attributes.route || [] : [],
    });
  }
  if (record.kind === "area" && role("MANAGER", "WORKER", "SUPER")) {
    const { areaLayers } = await import("../field/area-layers.js");
    await areaLayers(document.querySelector("#detailsmap"), [record], record.id);
  }
  await actions(record, detail, document.querySelector("#detailactions"));
  if (record.kind === "track")
    document
      .querySelector("#detailsmap")
      .insertAdjacentHTML(
        "beforeend",
        renderTemplate("pages/records/record-detail.html#track-legend"),
      );
  if (record.kind === "task")
    document
      .querySelector("#detailactions")
      .insertAdjacentHTML(
        "beforeend",
        renderTemplate("pages/records/record-detail.html#task-related-links", {
          fieldkitUrl: h(url("fieldkit", { taskId: record.id, space: "work" })),
          tracksUrl: h(url("list/track", { taskId: record.id, space: "work" })),
        }),
      );

  if (record.kind === "individual" && (U.who.id === record.ownerId || role("SUPER")))
    document
      .querySelector("#detailactions")
      .insertAdjacentHTML(
        "beforeend",
        renderTemplate("pages/records/record-detail.html#edit-individual", {
          href: h("#edit/" + record.id),
        }),
      );
  if (record.kind === "identify")
    (await import("../identify/count-editor.js")).countEditor(
      record,
      document.querySelector("#detailactions"),
    );
}
