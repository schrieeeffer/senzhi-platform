import { renderTemplate } from "../templates.js";
import { html as h } from "../ui.js";

export function textblock(k, v) {
  return v
    ? renderTemplate("components/text-section.html#text-section", { k: h(k), v: h(v) })
    : "";
}
