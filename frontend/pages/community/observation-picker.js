import { apiGet } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import { html } from "../../ui.js";

// The API validates ownership again when the post is submitted.
export function observationPicker(details, initialId) {
  const search = details.querySelector("[data-observation-search]");
  const select = details.querySelector("select");
  const status = details.querySelector("[role=status]");
  let chosen = initialId ? String(initialId) : "";
  let chosenLabel = chosen ? "观察 #" + chosen : "";
  let revision = 0,
    timer;
  function option(value, label) {
    return renderTemplate("pages/community/observation-picker.html#report-option", {
      value: html(value),
      label: html(label),
    });
  }
  function draw(rows) {
    const choices = new Map(
      rows.map((row) => [String(row.id), row.title + " · " + row.state]),
    );
    if (chosen && !choices.has(chosen)) choices.set(chosen, chosenLabel);
    select.innerHTML =
      option("", "不关联观察") +
      [...choices].map(([id, label]) => option(id, label)).join("");
    select.value = chosen;
    if (choices.has(chosen)) chosenLabel = choices.get(chosen);
  }
  async function load() {
    const request = ++revision;
    const query = new URLSearchParams({
      mine: "true",
      size: "15",
      q: search.value.trim(),
    });
    try {
      // 用当前用户、关键词与页码筛自己的观察。RecordController.list 返回的 rows 生成候选，
      // 选中的 id 随帖子作为 observationId 提交。
      const data = await apiGet("/api/list/observation?" + query);
      if (!details.isConnected || request !== revision) return;
      draw(data.rows);
      status.textContent =
        data.total > data.rows.length
          ? "显示前 15 条，可按名称缩小范围。"
          : data.rows.length
            ? ""
            : "没有找到对应的个人观察。";
    } catch (error) {
      if (request === revision) status.textContent = error.message;
    }
  }
  draw([]);
  select.onchange = () => {
    chosen = select.value;
    chosenLabel = select.selectedOptions[0].textContent;
  };
  details.ontoggle = () => {
    if (details.open) load();
  };
  search.oninput = () => {
    revision++;
    clearTimeout(timer);
    timer = setTimeout(load, 220);
  };
  if (details.open) load();
}
