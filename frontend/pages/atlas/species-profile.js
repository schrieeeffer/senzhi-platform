import { apiGet, apiPost } from "../../api.js";
import { table, clearSelectionNotice } from "../../components/record-table.js";
import { atlasManagement } from "../../layout/access.js";
import { birdRecordings } from "./bird-recordings.js";
import { treeShell, tree } from "./taxonomy-tree.js";
import { pageGo, listLink } from "../records/list-filters.js";
import { renderTemplate } from "../../templates.js";
import { html as h, ext, ref, setRoot, go, url, kv, refresh, role } from "../../ui.js";
import * as U from "../../ui.js";

// 从物种档案的“生境”“形态特征”反查数据，从同目录 species-profile.html 的 habitat、morphology 区块开始。
// 本函数把档案字段与带出处的资料拼成各段，记录详情由 RecordController.detail → RecordDetails.read 提供。
function renderCitedFacts(title, field, editorial, profiles) {
  const used = new Set();
  const sources = [];
  if (editorial) sources.push({ value: editorial, name: "森知图鉴" });
  for (const row of profiles) {
    const value = row[field];
    if (!value || used.has(value.trim())) continue;
    used.add(value.trim());
    sources.push({ ...row, value });
  }
  const note = (row) => {
    const bib = row.bibliography?.length
      ? renderTemplate("pages/atlas/species-profile.html#bibliography", {
          entryCount: row.bibliography.length,
          bibliography: row.bibliography
            .map((x) =>
              renderTemplate("pages/atlas/species-profile.html#bibliography-entry", {
                citation: h(x),
              }),
            )
            .join(""),
        })
      : "";
    return renderTemplate("pages/atlas/species-profile.html#cited-fact", {
      value: h(row.value),
      sourceLink: row.url ? ext(row.url, row.name || "来源条目") : h(row.name),
      sourceDetails: row.url
        ? renderTemplate("pages/atlas/species-profile.html#source-metadata", {
            items: [
              sourceType(row.url),
              row.attribution,
              row.license,
              row.simplified_display && "本条资料经简体转写",
              row.basis,
              row.matched_name && "来源学名 " + row.matched_name,
            ]
              .filter(Boolean)
              .map(h)
              .join(" · "),
          })
        : "",
      bibliography: bib,
    });
  };
  let body = sources.length
    ? note(sources[0])
    : renderTemplate("pages/atlas/species-profile.html#missing-fact", { title: h(title) });
  if (sources.length > 1)
    body += renderTemplate("pages/atlas/species-profile.html#additional-sources", {
      sourceCount: sources.length - 1,
      sources: sources.slice(1).map(note).join(""),
    });
  return body;
}

function sourceType(link) {
  let host;
  try {
    host = new URL(link).hostname.toLowerCase();
  } catch {
    return "来源待核对";
  }
  const domain = (s) => host === s || host.endsWith("." + s);
  if (
    domain("kew.org") ||
    domain("nparks.gov.sg") ||
    domain("si.edu") ||
    domain("fishbase.se")
  )
    return "机构物种资料";
  if (domain("gbif.org") || domain("catalogueoflife.org") || domain("sp2000.org.cn"))
    return "分类名录";
  if (domain("inaturalist.org")) return "社区观察 · 可查鉴定记录";
  if (domain("wikipedia.org") || domain("wikispecies.org"))
    return "协作百科 · 建议交叉核对";
  return "具名资料 · 查看原文";
}

function seasonalAndVersions(e) {
  if (!e) return "";
  const total = Array(12).fill(0),
    notes = Array.from({ length: 12 }, () => []);
  for (const r of e.months) {
    total[r.m - 1] += Number(r.n);
    notes[r.m - 1].push(r.phase + " " + r.n);
  }
  const names = {
    title: "中文名",
    latin: "学名",
    body: "简介",
    habitat: "生境",
    traits: "形态",
    expertNote: "专家注记",
    source: "出处",
    rank: "等级",
  };
  return renderTemplate("pages/atlas/species-profile.html#evidence-history", {
    observationCount: total.reduce((a, b) => a + b, 0),
    seasonalRecords: total.some(Boolean)
      ? renderTemplate("pages/atlas/species-profile.html#monthly-observations", {
          total: total
            .map((n, i) =>
              renderTemplate("pages/atlas/species-profile.html#month-bar", {
                notes: h(notes[i].join(" / ")),
                count: n,
                barHeight: Math.round((52 * n) / Math.max(...total)),
                month: i + 1,
              }),
            )
            .join(""),
          sources: e.sources
            .map((r) =>
              renderTemplate("pages/atlas/species-profile.html#observation-source", {
                ext: U.ext(r.source, String(r.observed).slice(0, 10) + " · " + r.phase),
                observer: h(r.observer),
                license: h(r.license),
              }),
            )
            .join(""),
        })
      : renderTemplate("pages/atlas/species-profile.html#no-seasonal-records"),
    revisionCount: e.revisions.length,
    revisions:
      e.revisions
        .map((r) =>
          renderTemplate("pages/atlas/species-profile.html#revision", {
            actor: h(r.actor),
            time: h(U.date(r.time)),
            changes: r.changes
              .map((c) =>
                renderTemplate("pages/atlas/species-profile.html#field-change", {
                  names: h(names[c.field] || c.field),
                  before: h(c.before || "原为空"),
                  after: h(c.after || "已清空"),
                }),
              )
              .join(""),
          }),
        )
        .join("") || renderTemplate("pages/atlas/species-profile.html#first-version"),
  });
}

export async function speciesDetail(profile, filters, renderId) {
  const manage = atlasManagement(filters);
  const scope = manage ? { space: "work" } : {};
  const species = profile.row,
    attributes = species.details,
    filter = { speciesId: species.id },
    [samples, observations, references] = await Promise.all([
      // 用 speciesId 向 RecordController.list 查询 sample。samples.rows 显示样本卡片，
      // publicOnly 按浏览或管理场景设置。
      apiGet(
        "/api/list/sample?" +
          new URLSearchParams({ ...filter, size: 6, publicOnly: !manage }),
      ),
      // 同一个 speciesId 再查公开 observation。RecordController.list 返回的 total 用来标出可查看的观察数。
      apiGet(
        "/api/list/observation?" +
          new URLSearchParams({ ...filter, publicOnly: true, size: 6 }),
      ),
      // 物种编号交给 AtlasController.references → Directory.references，q、page、size 用于检索和分页。
      // references 整页交给资料表格，显示摘录、出处和许可。
      apiGet(
        "/api/species/" +
          species.id +
          "/references?" +
          new URLSearchParams({
            page: filters.page || 1,
            size: filters.size || 8,
            q: filters.q || "",
          }),
      ),
    ]);
  if (renderId !== U.epoch) return;
  const relations = (profile.links[0] && profile.links[0].related) || [],
    profiles = profile.profiles || [];
  setRoot(
    treeShell(
      renderTemplate("pages/atlas/species-profile.html#profile", {
        speciesId: species.id,
        taxonomyPath: profile.path
          .map((a) =>
            ref(
              a.rank === "种"
                ? url("item/" + a.id, scope)
                : url("atlas", { ...scope, taxonId: a.id }),
              a.label,
            ),
          )
          .join(" / "),
        category: h(species.category),
        title: h(species.title),
        latin: h(attributes.latin),
        authority: h(attributes.authority || ""),
        coverPhoto: species.assetId
          ? renderTemplate("pages/atlas/species-profile.html#cover", {
              assetId: species.assetId,

              title: h(species.title),
              photoCredit: profile.cover?.url
                ? ext(profile.cover.url, profile.cover.credit || "照片出处")
                : h(profile.cover?.credit || "本地照片"),
            })
          : "",
        birdRecordings: birdRecordings(profile.birdRecordings, species.title),
        seasonalEvidence: seasonalAndVersions(profile.evidence),
        introduction: renderCitedFacts("物种介绍", "summary", species.body, profiles),
        habitat: renderCitedFacts("生境", "habitat", attributes.habitat, profiles),
        morphology: renderCitedFacts("形态特征", "morphology", attributes.traits, profiles),
        voucherRecords: (profile.vouchers || []).length
          ? renderTemplate("pages/atlas/species-profile.html#voucher-section", {
              vouchers: profile.vouchers
                .map((v) =>
                  renderTemplate("pages/atlas/species-profile.html#voucher", {
                    summary: h(v.summary),
                    ext: ext(v.url, v.name),
                    sourceType: h(sourceType(v.url)),
                    attribution: h(v.attribution),
                  }),
                )
                .join(""),
            })
          : "",
        classificationDetails: kv([
          ["专家补充", h(attributes.expertNote)],
          ["收录依据", ext(attributes.source, "名称与分类来源")],
          ...(profile.path || [])
            .filter((a) => a.taxon_url)
            .map((a) => ["属级分类依据", ext(a.taxon_url, a.latin + " · 分类原始记录")]),
          ...(profile.path || [])
            .filter((a) => a.label_source)
            .map((a) => ["分类中文名", ext(a.label_source, a.label + " · " + a.latin)]),
          ...profiles
            .filter((v) => v.vernacular)
            .map((v) => ["来源中文名", h(v.vernacular) + " · " + ext(v.url, v.name)]),
          ["名录编号", h(profile.taxonomy.external_key)],
          ["异名", h(profile.taxonomy.aliases || "未收录")],
        ]),
        emptySamples: !samples.total
          ? renderTemplate("pages/atlas/species-profile.html#empty-samples")
          : "",
        imageSamplesLink: listLink(
          "sample",
          { ...filter, category: "图像" },
          "图像 " + profile.imageCount,
        ),
        audioSamplesLink: listLink(
          "sample",
          { ...filter, category: "音频" },
          "音频 " + profile.audioCount,
        ),
        observationsLink: listLink(
          "observation",
          { ...filter, publicOnly: true },
          "公开观察 " + observations.total,
        ),
        sampleCards: samples.rows
          .map((m) =>
            renderTemplate("pages/atlas/species-profile.html#sample-link", {
              id: m.id,
              category:
                m.category === "图像"
                  ? renderTemplate("pages/atlas/species-profile.html#sample-photo", {
                      assetId: m.assetId,
                      title: h(m.title),
                    })
                  : U.icon("sound"),
              title: h(m.title),
            }),
          )
          .join(""),
        referenceQuery: h(filters.q || ""),
      }),
    ),
  );
  (await import("./species-network.js")).speciesNetwork(
    document.querySelector("#species-network"),
    profile,
    relations,
    observations.total,
  );
  if (renderId !== U.epoch) return;
  const actions = document.getElementById("speciesactions");
  const favorite = actions.querySelector("[data-favorite]");
  favorite.firstElementChild.hidden = Boolean(profile.favorite.length);
  favorite.lastElementChild.hidden = !profile.favorite.length;
  favorite.onclick = () => U.safe(async () => {
    if (!U.who.id) return U.login();
    if (profile.favorite.length)
      // favorite 里是收藏记录的编号。removeRows 把这些编号交给 RecordController.remove，完成后重新读取档案。
      return U.removeRows("favorite", profile.favorite, refresh, "取消收藏");
    // parentId 是物种编号。RecordController.create → Workflows.create 创建当前用户的 favorite，
    // 刷新档案后显示“取消收藏”。
    await apiPost("/api/create/favorite", { parentId: species.id });
    refresh();
  });
  actions.querySelector("[data-chat]").href = url("chat", { question: species.title + "的特征是什么？" });
  actions.querySelector("[data-question]").href = url("new/question", { title: "请教" + species.title + "的特征" });
  const suggestion = actions.querySelector("[data-suggest]");
  suggestion.hidden = !role("EXPERT", "SUPER");
  suggestion.href = url("new/suggestion", { speciesId: species.id });
  const edit = actions.querySelector("[data-edit-species]");
  edit.hidden = !manage;
  edit.href = url("edit/" + species.id, scope);
  table(
    document.querySelector("#refs"),
    "reference",
    references,
    [
      [
        "资料 / 出处",
        (t) =>
          renderTemplate("pages/atlas/species-profile.html#reference-source", {
            ext: ext(t.url, t.name),
            sourceType: h(sourceType(t.url)),
            attribution: h(t.attribution),
          }),
      ],
      ["类型", (t) => h(t.resource_type)],
      [
        "资料内容",
        (t) =>
          renderTemplate("pages/atlas/species-profile.html#reference-excerpt", {
            items: [t.summary, t.habitat, t.morphology]
              .filter(Boolean)
              .map(h)
              .join(renderTemplate("pages/atlas/species-profile.html#line-break")),
            license: h(t.license),
          }),
      ],
    ],
    (p, s) => pageGo("item/" + species.id, filters, p, s),
    refresh,
    manage ? { can: () => true } : null,
  );
  U.submit(document.querySelector("#refq"), (v) => {
    clearSelectionNotice(document.querySelector("#refs"));
    go("item/" + species.id, { ...filters, ...v, page: 1 });
  });
  await tree(species.id, scope);
}
