import { apiGet, apiPost } from "../../api.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";
import { clearSelectionNotice, table } from "../../components/record-table.js";
const h = U.html;
function options(entries, selected) {
  return entries
    .map(([v, t]) =>
      renderTemplate("pages/admin/account-audit.html#option", {
        v: h(v),
        selected: String(selected ?? "") === String(v) ? "selected" : "",
        t: h(t),
      }),
    )
    .join("");
}
const actions = {
  create: "创建业务记录",
  edit: "编辑业务记录",
  act: "执行业务操作",
  identify: "提交识别",
  ask: "提交智能问答",
  authorize: "处理账号授权",
  reviewResult: "申请识别复核",
  maintain: "维护分类与物种",
};
const statesText = (r) => (r.prev_state ? r.prev_state + " → " : "") + (r.next_state || "");
export async function auditDesk(q, renderId) {
  if (!U.who.id) {
    U.go("login", { next: "audit" });
    return;
  }
  if (!U.role("SUPER", "ADMIN")) throw Error("角色授权与平台日志仅向系统管理员开放");
  const [users, choices] = await Promise.all([
    // AdminController.accountList 返回当前可管理的账号。rows 中的账号用于选择授权对象。
    apiGet("/api/list/account?size=30"),
    // WorkspaceController.choices 返回 units，单位下拉框显示单位名称，保存时提交所选单位的 id。
    U.choices(),
  ]);
  let initial = q.account
    ? users.rows.find((u) => u.id === +q.account)
    : users.rows.find((u) => u.login === "expert01");
  if (!initial && q.account)
    // 从网址取得 account 编号，交给 AdminController.accountList 按 id 查询。rows[0] 用于回填授权表单。
    initial = (await apiGet("/api/list/account?id=" + Number(q.account))).rows[0];
  if (renderId !== U.epoch) return;
  U.setRoot(
    renderTemplate("pages/admin/account-audit.html#audit-desk", {
      listIcon: U.icon("list"),
      role: U.role("SUPER")
        ? U.ref("#overview", "数据概览", "btn quiet")
        : U.ref("#workspace", "管理工作台", "btn quiet"),
      ref: U.ref("#list/account?space=work", "账号与单位 →"),
    }),
  );
  const root = document.querySelector(".audit-desk"),
    search = root.querySelector("#aud-find"),
    picker = root.querySelector("#aud-user"),
    auth = root.querySelector(".authorization-form"),
    filters = root.querySelector(".audit-filters"),
    summary = root.querySelector(".account-summary"),
    out = root.querySelector("[data-authorized]");
  let accounts = users.rows.slice(),
    current = null,
    accountRequest = 0,
    logRequest = 0,
    searchTimer,
    page = 1,
    size = 10;
  for (const key of ["q", "since", "until", "scope", "view"])
    if (q[key]) filters.elements[key].value = q[key];
  function fillUsers(rows, prefer) {
    accounts = rows;
    picker.innerHTML = options(
      rows.map((r) => [r.id, r.login + " · " + r.name]),
      prefer,
    );
    current = rows.find((r) => r.id === Number(picker.value)) || null;
    showUser();
  }
  function showUser() {
    if (!current) {
      summary.textContent = "没有匹配的账号";
      auth.hidden = true;
      return;
    }
    auth.hidden = !current.canAuthorize;
    const protectedSuper = current.protectedSuper;
    for (const control of [auth.elements.role, auth.elements.active]) {
      control.closest("label").hidden = protectedSuper;
      control.disabled = protectedSuper;
    }
    const permitted = Object.keys(U.roles).filter(
      (r) =>
        r !== "GUEST" &&
        (U.role("SUPER") || !["ADMIN", "SUPER"].includes(r) || r === current.role),
    );
    auth.elements.role.innerHTML = options(
      permitted.map((r) => [r, U.roles[r]]),
      current.role,
    );
    auth.elements.unitId.innerHTML = options(
      [["", "无所属单位"], ...choices.units.map((u) => [u.id, u.title])],
      current.unit_id,
    );
    auth.elements.active.value = current.active ? "1" : "0";
    summary.innerHTML = renderTemplate("pages/admin/account-audit.html#account-identity", {
      login: h(current.login),
      name: h(current.name),
      roles: h(U.roles[current.role]),
      certification_status: h(
        current.certification_status
          ? "专家状态 · " + current.certification_status
          : current.active
            ? "账号已启用"
            : "账号已停用",
      ),
    });
  }
  async function loadLog() {
    const request = ++logRequest,
      f = U.formData(filters),
      params = new URLSearchParams({
        q: f.q,
        since: f.since,
        until: f.until,
        businessOnly: f.view === "business",
        archived: f.view === "archived",
        page,
        size,
      });
    if (f.scope && current)
      params.set(f.scope === "target" ? "targetAccountId" : "actorId", current.id);
    if (f.scope && !current) {
      root.querySelector("#audit-log").textContent = "请先选择一个账号";
      return;
    }
    // 把日志关键词、日期和操作人或目标账号等筛选交给 AdminController.logList → systemList。
    // 返回的 rows 显示在日志表，total 用于翻页。
    const data = await apiGet("/api/list/log?" + params);
    if (request !== logRequest || !root.isConnected) return;
    page = data.page;
    table(
      root.querySelector("#audit-log"),
      "log",
      data,
      [
        ["操作时间", (r) => h(U.date(r.created_at))],
        [
          "操作人",
          (r) =>
            renderTemplate("pages/admin/account-audit.html#log-actor", {
              actor_login: h(r.actor_login || r.actor || "系统"),
              actor: h(r.actor || ""),
              roleIdentity: h(U.roleIdentity(r)),
            }),
        ],
        ["业务行为", (r) => h(actions[r.action_name] || r.action_name)],
        [
          "对象 / 结果",
          (r) =>
            renderTemplate("pages/admin/account-audit.html#log-target", {
              names: h(U.names[r.business_kind || r.object_type] || r.object_type || ""),
              object_id: r.object_id ? " #" + Number(r.object_id) : "",
              statesText: h(statesText(r)),
              object_title: r.object_title ? " · " + h(r.object_title) : "",
              note: r.note ? " · " + h(r.note) : "",
            }),
        ],
      ],
      (p, s) => {
        page = p;
        size = s;
        U.safe(loadLog);
      },
      () => U.safe(loadLog),
      { can: (row) => !row.archived, verb: "归档" },
    );
  }
  if (initial && !accounts.some((x) => x.id === initial.id)) accounts.unshift(initial);
  fillUsers(accounts, initial?.id);
  picker.onchange = () => {
    current = accounts.find((r) => r.id === +picker.value);
    out.textContent = "";
    showUser();
    if (filters.elements.scope.value) {
      page = 1;
      U.safe(loadLog);
    }
  };
  search.oninput = () => {
    const request = ++accountRequest;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(
      () =>
        U.safe(async () => {
          // 把搜索框文字作为 q 交给 AdminController.accountList。候选项显示登录名和姓名，选中时保留账号 id。
          const d = await apiGet(
            "/api/list/account?size=30&q=" + encodeURIComponent(search.value.trim()),
          );
          if (request !== accountRequest || !root.isConnected) return;
          out.textContent = "";
          fillUsers(d.rows, current?.id);
          if (filters.elements.scope.value) {
            page = 1;
            await loadLog();
          }
        }),
      180,
    );
  };
  U.submit(auth, async (v) => {
    const target = current;
    if (!target?.canAuthorize) return;
    // 路径里的 target.id 指定要改的账号。
    // role、unitId、active 交给 AdminController.account → Accounts.authorize，
    // 分别更新角色、所属单位和启停状态。
    await apiPost("/api/account/" + target.id, {
      ...(target.protectedSuper ? {} : { role: v.role, active: v.active === "1" }),
      unitId: v.unitId || null,
      expectedRole: target.role,
      expectedUnit: target.unit_id,
      expectedActive: target.active,
    });
    // 保存后按同一 id 重读 AdminController.accountList，使用数据库返回的账号重新填表。
    const fresh = (await apiGet("/api/list/account?id=" + target.id)).rows[0];
    if (!root.isConnected) return;
    if (current?.id === target.id && fresh) {
      accounts = accounts.map((r) => (r.id === fresh.id ? fresh : r));
      current = fresh;
      showUser();
    }
    out.textContent = "已保存 " + target.login + " 的授权，变更已写入日志。";
    page = 1;
    await loadLog();
    if (target.id === U.who.id) {
      // 调整到当前账号时，向 AuthController.me 重新取身份交给 U.user，使菜单和按钮按新权限显示。
      U.user(await apiGet("/api/me"));
      U.refresh();
    }
  });
  U.submit(filters, async () => {
    clearSelectionNotice(root.querySelector("#audit-log"));
    page = 1;
    await loadLog();
  });
  root.querySelector("[data-reload]").onclick = () => U.safe(loadLog);
  await loadLog();
}
