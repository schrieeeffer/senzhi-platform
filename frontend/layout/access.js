import { role, url, who } from "../ui.js";

const editorial = new Set(["species", "taxon", "unit", "article", "relation", "setting"]);
const unitManagement = new Set(["project", "area", "zone", "task", "sample"]);
const fieldLists = new Set([
  "project",
  "area",
  "zone",
  "task",
  "plan",
  "point",
  "flight",
  "track",
  "exception",
]);
const personalVerbs = {
  favorite: "取消收藏",
  session: "删除会话",
  identify: "删除记录",
  observation: "删除观察",
  notice: "删除通知",
  question: "删除提问",
  sample: "删除样本",
  individual: "删除个体资料",
  expertApplication: "删除申请",
  suggestion: "删除建议",
  review: "删除申请",
};
const moderator = () => role("ADMIN", "SUPER");
const fieldMember = () => role("WORKER", "MANAGER", "SUPER");
export const atlasManagement = (q) => q.space === "work" && moderator();

export function canCreate(kind) {
  if (!who.id) return false;
  if (editorial.has(kind)) return moderator();
  if (["area", "zone", "project", "task"].includes(kind)) return role("MANAGER", "SUPER");
  if (kind === "flight") return role("WORKER", "SUPER");
  if (kind === "suggestion") return role("EXPERT", "SUPER");
  return [
    "post",
    "question",
    "sample",
    "observation",
    "expertApplication",
    "individual",
  ].includes(kind);
}

export function canEdit(row, detail) {
  if (!who.id) return false;
  if (editorial.has(row.kind)) return moderator();
  const own = row.ownerId === who.id || role("SUPER");
  if (row.kind === "individual") return own;
  if (row.kind === "observation") return own && ["草稿", "需补正"].includes(row.state);
  if (row.kind === "post") return own && ["草稿", "退回修改", "已发布"].includes(row.state);
  if (row.kind === "sample") return detail.canDelete === true;
  if (["area", "zone", "project", "task"].includes(row.kind)) {
    const manager = role("SUPER") || (role("MANAGER") && row.unitId === who.unitId);
    return manager && (row.kind !== "task" || ["草稿", "已拒收"].includes(row.state));
  }
  return false;
}

// Return a destination only when an old bookmark points to another role's workspace.
export function redirectFor(path, q) {
  const [page, kind] = path.split("/");
  const home = who.id ? ["workspace"] : ["login", { next: url(path, q).slice(1) }];
  const { space, ...publicQuery } = q;
  if (
    (page === "atlas" || (page === "list" && kind === "species")) &&
    space === "work" &&
    !moderator()
  )
    return ["atlas", publicQuery];
  if (page === "fieldmap" && space === "work" && !fieldMember())
    return ["fieldmap", publicQuery];
  if (page === "audit" && !moderator()) return home;
  if (page === "overview" && !role("SUPER", "MANAGER")) return home;
  if (page === "export" && !fieldMember()) return home;
  if (
    page === "fieldkit" &&
    !fieldMember() &&
    (navigator.onLine || !localStorage.getItem("senzhi-field-owner"))
  )
    return home;
  if (page === "edit" && !who.id) return home;
  if (page === "new" && !canCreate(kind)) return home;
  if (page !== "list") return;
  if (kind === "bookmark") return who.id ? ["community", { scope: "saved" }] : home;
  if (["post", "comment"].includes(kind) && !moderator())
    return ["community", q.mine === "true" && who.id ? { scope: "mine" } : {}];
  if (q.mine === "true" && !who.id) return home;
  if (kind === "account" && !role("SUPER", "ADMIN", "MANAGER")) return home;
  if (["setting", "unit", "log", "report"].includes(kind) && !moderator()) return home;
  if (kind === "taxon" && !moderator()) return ["atlas"];
  if (fieldLists.has(kind) && !fieldMember()) return home;
  if (kind === "suggestion" && !role("EXPERT", "ADMIN", "SUPER")) return home;
  if (["expertApplication", "review"].includes(kind) && !who.id) return home;
  if (["identify", "individual", "favorite", "notice", "session"].includes(kind) && !who.id)
    return home;
  if (space === "work" && ["article", "relation"].includes(kind) && !moderator())
    return [path, publicQuery];
  if (space === "work" && kind === "sample" && !q.mine && !moderator() && !fieldMember())
    return [path, publicQuery];
  if (
    space === "work" &&
    kind === "question" &&
    !q.mine &&
    !role("EXPERT", "ADMIN", "SUPER")
  )
    return [path, who.id ? { ...q, mine: "true" } : publicQuery];
  if (kind === "expertApplication" && !q.mine && !moderator())
    return [path, { ...q, mine: "true" }];
}

export function listAction(kind, page, q, work) {
  if (!work) return;
  if (kind === "account") return { can: (row) => row.canDeactivate, verb: "停用" };
  if (kind === "log") return { can: (row) => moderator() && !row.archived, verb: "归档" };
  const manages = moderator() || (role("MANAGER") && unitManagement.has(kind));
  const personal =
    personalVerbs[kind] && (q.mine === "true" || kind === "notice" || !manages);
  if (!personal && !manages) return;
  const ids = new Set(page.removableIds || []);
  return {
    can: (row) => ids.has(row.id) && (!personal || row.ownerId === who.id),
    verb: personal ? personalVerbs[kind] : "移出",
  };
}
