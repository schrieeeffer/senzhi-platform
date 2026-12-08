// 模板键就是相对 frontend/ 的真实文件路径和 <template id>。
// 键是业务目录名，下面列出切换到这个业务时要读取的 HTML 文件。
// 浏览器中检查一个元素，向上找 data-view。它记录的是实际模板文件与片段名，例如 frontend/pages/atlas/species-profile.html#profile。
const templateFiles = {
  account: ["pages/account/account.html"],
  admin: [
    "pages/admin/account-audit.html",
    "pages/admin/overview-samples.html",
    "pages/admin/overview.html",
  ],
  atlas: [
    "components/text-section.html",
    "pages/atlas/bird-recordings.html",
    "pages/atlas/species-list.html",
    "pages/atlas/species-network.html",
    "pages/atlas/species-profile.html",
    "pages/atlas/taxonomy-tree.html",
  ],
  chat: ["pages/chat/answer-sources.html", "pages/chat/chat.html"],
  community: [
    "pages/community/cards.html",
    "pages/community/compose.html",
    "pages/community/credit.html",
    "pages/community/discussion.html",
    "pages/community/feed.html",
    "pages/community/observation-picker.html",
    "pages/community/thread.html",
  ],
  editor: [
    "pages/editor/record-editor.html",
    "pages/field/point-designer.html",
    "pages/field/zone-overlap.html",
  ],
  field: [
    "pages/field/area-layers.html",
    "pages/field/map-controls.html",
    "pages/field/offline-collection.html",
    "pages/field/survey-map.html",
    "pages/field/survey-results.html",
  ],
  identify: [
    "pages/expert/request-review.html",
    "pages/identify/audio-preview.html",
    "pages/identify/audio-tools.html",
    "pages/identify/batch-results.html",
    "pages/identify/count-editor.html",
    "pages/identify/identify.html",
    "pages/identify/individuals.html",
    "pages/identify/result-card.html",
  ],
  records: [
    "pages/admin/account-permissions.html",
    "pages/expert/review-decision.html",
    "pages/records/list-filters.html",
    "pages/records/public-resources.html",
    "pages/records/record-actions.html",
    "pages/records/record-detail.html",
    "pages/records/record-list.html",
  ],
  shared: [
    "components/icons.html",
    "components/file-upload.html",
    "components/model-options.html",
    "components/pagination.html",
    "components/record-table.html",
    "components/ui-elements.html",
    "layout/navigation.html",
    "layout/route-error.html",
    "pages/observations/observation-list.html",
  ],
};

const templates = new Map();
const loading = new Map();

const voidElements = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

// 一个片段可能输出多块并列内容。给各根元素标出文件位置；嵌入的子模板保留自己的位置。
function markViewRoots(markup, key) {
  let depth = 0;
  const tags = /<!--[\s\S]*?-->|<\/?([a-z][\w:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  return markup.replace(tags, (tag, element) => {
    if (!element) return tag;
    if (tag.startsWith("</")) {
      depth = Math.max(0, depth - 1);
      return tag;
    }
    const root = depth === 0;
    if (!voidElements.has(element.toLowerCase()) && !tag.endsWith("/>")) depth++;
    return root
      ? tag.replace("<" + element, "<" + element + ' data-view="frontend/' + key + '"')
      : tag;
  });
}

async function readTemplateFile(file) {
  // file 是相对 frontend/ 的模板路径。WebRelease.asset 按当前版本返回 HTML，
  // readTemplateFile 以文件路径和模板 id 登记片段，供 renderTemplate 填数据。
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw Error("无法读取页面模板：" + file);
  const source = await response.text();
  // 保留表格行、下拉选项和属性的原始 HTML，绑定数据后由所在页面一次解析。
  const blocks = source.matchAll(
    /<template\s+id\s*=\s*["']([\w-]+)["']\s*>([\s\S]*?)<\/template\s*>/g,
  );
  let count = 0;
  for (const [, name, markup] of blocks) {
    const key = file + "#" + name;
    templates.set(
      key,
      markViewRoots(markup, key)
        .replace(/^\s*\r?\n|\r?\n\s*$/g, "")
        .replace(/>\r?\n[ \t]*</g, "><"),
    );
    count++;
  }
  if (!count) throw Error("页面模板为空：" + file);
}

export function loadTemplateFile(file) {
  if (!loading.has(file)) {
    loading.set(
      file,
      readTemplateFile(file).catch((error) => {
        loading.delete(file);
        throw error;
      }),
    );
  }
  return loading.get(file);
}

export function loadTemplates(...groups) {
  return Promise.all(groups.flatMap((group) => templateFiles[group]).map(loadTemplateFile));
}

// 插入的文字和属性由调用处的 html() 转义；列表和按钮可使用已经渲染好的 HTML。
export function renderTemplate(key, values = {}) {
  const markup = templates.get(key);
  if (markup === undefined) throw Error("未加载页面模板：" + key);
  return markup
    .replace(/^\s*\r?\n|\r?\n\s*$/g, "")
    .replace(/\{\{(\w+)\}\}/g, (_, field) => {
      if (!Object.prototype.hasOwnProperty.call(values, field))
        throw Error(key + " 缺少字段 " + field);
      return String(values[field]);
    });
}

// 从 HTML 模板取一个真实节点，供调用方填写数据或绑定事件。
export function templateElement(key, values = {}) {
  const template = document.createElement("template");
  template.innerHTML = renderTemplate(key, values);
  return template.content.firstElementChild;
}
