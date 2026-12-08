import { apiGet } from "../../api.js";
import { table } from "../../components/record-table.js";
import { atlasManagement } from "../../layout/access.js";
import { treeShell, tree } from "./taxonomy-tree.js";
import { preference, pageGo, filterBox, wireQuery } from "../records/list-filters.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { html as h, ref, head, setRoot, url, refresh } from "../../ui.js";

export async function showAtlas(filters, renderId) {
  // 把关键词 q、分类节点 taxonId、资料筛选 coverage 及分页条件交给 AtlasController.searchSpecies → Directory.search。
  // rows 放进物种表，total 用于分页。
  const sourceUrl =
    "/api/list/species?" + new URLSearchParams({ size: preference(), ...filters });
  const speciesPage = await apiGet(sourceUrl);
  const taxonomyPath = filters.taxonId
    // 选了分类节点时，把 taxonId 交给 AtlasController.path → Directory.path。
    // 从根到该节点的名称用于显示当前位置。
    ? await apiGet("/api/directory/" + Number(filters.taxonId) + "/path")
    : [];
  if (renderId !== U.epoch) return;
  const manage = atlasManagement(filters);
  const scope = manage ? { space: "work" } : {};
  const filter = renderTemplate("pages/atlas/species-list.html#search-filters", {
    categoryOptions: ["动物", "植物"]
      .map((g) =>
        renderTemplate("pages/atlas/species-list.html#category-option", {
          selected: filters.category === g ? "selected" : "",
          categoryName: g,
        }),
      )
      .join(""),
    coverageOptions: [
      ["", "全部资料"],
      ["full", "四项齐全"],
      ["intro", "有中文介绍"],
      ["habitat", "有生境"],
      ["morphology", "有形态特征"],
      ["photo", "有本地照片"],
      ["audio", "有野外鸟声"],
      ["pending", "四项待补录"],
    ]
      .map(([v, l]) =>
        renderTemplate("pages/atlas/species-list.html#coverage-option", {
          value: v,
          selected: filters.coverage === v ? "selected" : "",
          label: l,
        }),
      )
      .join(""),
  });
  setRoot(
    treeShell(
      renderTemplate("pages/atlas/species-list.html#search-results", {
        sourceUrl: h(sourceUrl),
        heading: head(
          manage ? "物种资料管理" : "物种图鉴",
          taxonomyPath.map((x) => x.label).join(" / "),
          renderTemplate("pages/atlas/species-list.html#catalog-downloads", {
            downloadIcon: U.icon("download"),
            birdCoverageLink:
              filters.coverage === "audio"
                ? renderTemplate("pages/atlas/species-list.html#bird-coverage-download")
                : "",
            addSpeciesLink: manage
              ? renderTemplate("pages/atlas/species-list.html#add-species", {
                  plusIcon: U.icon("plus"),
                })
              : "",
          }),
        ),
        searchForm: filterBox("species", filters, filter),
      }),
    ),
  );
  wireQuery("atlas", filters);
  table(
    document.querySelector("#specieslist"),
    "species",
    speciesPage,
    [
      [
        "中文名 / 学名",
        (r) =>
          renderTemplate("pages/atlas/species-list.html#species-name", {
            profileLink: ref(url("item/" + r.id, scope), r.title),
            latin: h(r.details.latin),
          }),
      ],
      ["类别", (r) => h(r.category)],
      [
        "本地资料",
        (r) => {
          const fields = [
            [r.details.hasIntro, "介绍"],
            [r.details.hasHabitat, "生境"],
            [r.details.hasMorphology, "形态"],
            [r.assetId, "照片"],
            [r.details.hasAudio, "鸟声"],
          ]
            .filter(([v]) => v)
            .map(([, label]) => label);
          return ref(
            url("item/" + r.id, scope),
            fields.length ? fields.join(" · ") : "查看名录",
          );
        },
      ],
    ],
    (p, s) => pageGo("atlas", filters, p, s),
    refresh,
    manage ? { can: () => true } : null,
  );
  await tree(history.state?.atlasPick || +filters.taxonId || null, scope);
}
