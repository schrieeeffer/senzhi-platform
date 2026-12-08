import { apiGet } from "../../api.js";
import { toast } from "../../ui.js";

export function bindSpeciesSearch(select) {
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "按中文名、学名或异名搜索";
  search.setAttribute("aria-label", "搜索全部物种");
  select.parentElement.insertBefore(search, select);
  const initial = [...select.options].map((o) => o.cloneNode(true));
  const initialId = select.value;
  let generation = 0,
    timer;
  search.oninput = () => {
    const key = search.value.trim(),
      token = ++generation;
    clearTimeout(timer);
    select.options.length = 0;
    if (!key) {
      initial.forEach((o) => select.add(o.cloneNode(true)));
      select.value = initialId;
      return;
    }
    select.add(new Option("正在查询…", ""));
    timer = setTimeout(async () => {
      try {
        // 把输入框的中文名或学名作为 q 交给 AtlasController.searchSpecies。返回的 rows 生成候选项，
        // 选中后保存的是物种 id。
        const result = await apiGet(
          "/api/list/species?size=30&q=" + encodeURIComponent(key),
        );
        if (generation !== token) return;
        select.options.length = 0;
        select.add(new Option(result.rows.length ? "请选择物种" : "没有匹配的物种", ""));
        result.rows.forEach((r) =>
          select.add(new Option(r.title + " · " + r.details.latin + " · #" + r.id, r.id)),
        );
        if (result.rows.length === 1) select.value = result.rows[0].id;
      } catch (error) {
        if (generation === token) {
          select.options[0].text = "查询失败";
          toast(error.message, true);
        }
      }
    }, 250);
  };
}
