import { loadTemplates, renderTemplate } from "../../templates.js";
import { html } from "../../ui.js";
import { table } from "../../components/record-table.js";
const host = document.querySelector("#practice-list");
function render(section) {
  const rows = [...section.querySelectorAll("li[data-id]")].map((li) => ({
    id: Number(li.dataset.id),
    title: li.querySelector("a").textContent,
    state: li.querySelector("span").textContent,
  }));
  table(
    host,
    "observation",
    {
      rows,
      total: +section.dataset.total,
      page: +section.dataset.page,
      size: +section.dataset.size,
    },
    [
      [
        "观察",
        (r) =>
          renderTemplate("pages/observations/observation-list.html#observation-link", {
            id: r.id,
            title: html(r.title),
          }),
      ],
      ["状态", (r) => html(r.state)],
      [
        "草稿",
        (r) =>
          r.state === "草稿"
            ? renderTemplate("pages/observations/observation-list.html#edit-observation", {
                id: r.id,
              })
            : "—",
      ],
    ],
    (page, size) => {
      const url = new URL(location.href);
      url.searchParams.set("page", page);
      url.searchParams.set("size", size);
      // 把当前关键词、排序以及新的 page、size 交给 ObservationServlet.doGet。Servlet 查出这一页，
      // 再由 observations.jsp 输出 HTML。
      location.assign(url);
    },
    async () => {
      // 删除后向 ObservationServlet.doGet 重取当前列表页。响应是 observations.jsp 生成的 HTML，
      // render 只取 #practice-list 中的新记录和分页数据。
      const response = await fetch(location.href);
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      const fresh = doc.querySelector("#practice-list");
      if (fresh) render(fresh);
      else location.reload();
    },
    { can: (row) => row.state === "草稿", verb: "删除观察" },
  );
}
loadTemplates("shared")
  .then(() => render(host))
  .catch(() => {
    // JSP 已经输出观察列表，模板加载失败时保留可读的服务端内容。
  });
