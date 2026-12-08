import { renderTemplate } from "../templates.js";
import { html, removeRows, toast } from "../ui.js";
import { bindPager, pager } from "./pagination.js";

const readOnly = "当前权限或记录状态不允许删除";
function selectAll() {
  return renderTemplate("components/record-table.html#select-all");
}

function verb(action) {
  return action ? action.verb || "移出" : "删除";
}

function toolbar(action, cards) {
  return renderTemplate("components/record-table.html#bulk-actions", {
    cards: cards ? "" : "mobileSelect",
    all: selectAll(),
    verb: html(verb(action)),
  });
}

function checkbox(row) {
  return renderTemplate("components/record-table.html#select-row", {
    id: Number(row.id),
    title: html(row.title || row.name || "记录 " + row.id),
  });
}

function single(row, action) {
  return renderTemplate("components/record-table.html#remove-row", {
    id: Number(row.id),
    can: action?.can(row) ? "" : ' disabled title="' + readOnly + '"',
    verb: html(verb(action)),
  });
}

export function clearSelectionNotice(parent) {
  if (parent?.querySelector("[data-row]:checked")) toast("已清空本页选择");
}

function bind(parent, kind, result, onPage, after, action) {
  const boxes = [...parent.querySelectorAll("[data-row]")];
  const allowed = new Set(
    result.rows.filter((r) => action?.can(r)).map((r) => Number(r.id)),
  );
  const selected = () => [
    ...new Set(boxes.filter((b) => b.checked).map((b) => Number(b.dataset.row))),
  ];
  const batch = parent.querySelector("[data-batch]");
  function update() {
    const ids = selected();
    const blocked = ids.some((id) => !allowed.has(id));
    parent.querySelector("[data-count]").textContent = "已选 " + ids.length + " 条";
    batch.disabled = !ids.length || blocked;
    parent.querySelector("[data-hint]").textContent =
      !allowed.size && boxes.length
        ? readOnly
        : blocked
          ? "所选记录中含只读项，请取消勾选这些项后再操作"
          : "";
    for (const box of parent.querySelectorAll("[data-all]")) {
      box.disabled = !boxes.length;
      box.checked = !!boxes.length && boxes.every((b) => b.checked);
      box.indeterminate = ids.length > 0 && !box.checked;
    }
  }
  boxes.forEach((b) => (b.onchange = update));
  for (const toggle of parent.querySelectorAll("[data-all]"))
    toggle.onchange = () => {
      boxes.forEach((b) => (b.checked = toggle.checked));
      update();
    };
  for (const b of parent.querySelectorAll("[data-del]:not(:disabled)"))
    // 单行按钮把该行 id 交给 ui.js 的 removeRows，再由 RecordController.remove 按 kind 处理。
    b.onclick = () => removeRows(kind, [Number(b.dataset.del)], after, action.verb);
  batch.onclick = () => {
    // 批量按钮从勾选框取 ids，走同一删除接口。结束后 after 重新读取当前页。
    if (!batch.disabled) removeRows(kind, selected(), after, action.verb);
  };
  update();
  bindPager(parent, result, (page, size) => {
    clearSelectionNotice(parent);
    onPage(page, size);
  });
}

export function table(parent, kind, result, columns, onPage, after, action) {
  const body = result.rows
    .map((row) =>
      renderTemplate("components/record-table.html#record-row", {
        id: row.id,
        checkbox: checkbox(row),
        columns: columns
          .map(([label, render], i) =>
            renderTemplate("components/record-table.html#value-cell", {
              i: i ? "" : "maincell",
              label: html(label),
              render: render(row),
            }),
          )
          .join(""),
        single: single(row, action),
      }),
    )
    .join("");
  parent.innerHTML = renderTemplate("components/record-table.html#record-table", {
    toolbar: toolbar(action, false),
    selectAll: selectAll(),
    headers: columns
      .map(([label]) =>
        renderTemplate("components/record-table.html#column-header", {
          label: html(label),
        }),
      )
      .join(""),
    rows: body,
    emptyRow: body ? "" : renderTemplate("components/record-table.html#empty-table"),
    pagination: pager(result),
  });
  bind(parent, kind, result, onPage, after, action);
}

export function cards(
  parent,
  kind,
  result,
  render,
  listClass,
  onPage,
  after,
  action,
  empty,
) {
  parent.innerHTML =
    toolbar(action, true) +
    (result.rows.length
      ? renderTemplate("components/record-table.html#card-grid", {
          listClass,
          rows: result.rows
            .map((row, index) =>
              renderTemplate("components/record-table.html#record-card", {
                checkbox: checkbox(row),
                render: render(row, index),
                single: single(row, action),
              }),
            )
            .join(""),
        })
      : renderTemplate("components/record-table.html#empty-cards", {
          empty: html(empty || "没有符合条件的记录"),
        })) +
    pager(result);
  bind(parent, kind, result, onPage, after, action);
}
