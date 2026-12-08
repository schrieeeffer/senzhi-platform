import { renderTemplate } from "../templates.js";
import { nfmt } from "../ui.js";

export function pager({ page = 1, size = 10, total = 0, maxSize = 100 }) {
  const last = Math.max(1, Math.ceil(total / size));
  const sizes = [...new Set([8, 10, 20, 50, size])]
    .filter((n) => n <= maxSize)
    .sort((a, b) => a - b);
  return renderTemplate("components/pagination.html#pagination", {
    total: nfmt(total),
    page,
    last,
    previousDisabled: page <= 1 ? "disabled" : "",
    nextDisabled: page >= last ? "disabled" : "",
    pageSizes: sizes
      .map((n) =>
        renderTemplate("components/pagination.html#page-size-option", {
          selected: n === size ? "selected" : "",
          pageSize: n,
        }),
      )
      .join(""),
  });
}

export function bindPager(parent, { page = 1, size = 10 }, onPage) {
  parent.querySelector("[data-prev]").onclick = () => onPage(page - 1, size);
  parent.querySelector("[data-next]").onclick = () => onPage(page + 1, size);
  parent.querySelector("[data-size]").onchange = (event) =>
    onPage(1, Number(event.target.value));
}
