import { showList } from "../records/record-list.js";
import { renderTemplate } from "../../templates.js";
import * as U from "../../ui.js";

export async function individuals(renderId) {
  if (!U.who.id) return U.login();
  await showList("individual", { mine: true }, renderId);
  if (renderId !== U.epoch) return;
  document.querySelector(".pagehead")?.insertAdjacentHTML(
    "afterend",
    renderTemplate("pages/identify/individuals.html#individual-actions", {
      ref: U.ref("#new/individual", "登记个体与照片", "primary"),
    }),
  );
}
