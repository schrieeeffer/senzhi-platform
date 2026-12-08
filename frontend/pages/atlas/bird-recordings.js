import { renderTemplate } from "../../templates.js";
import { ext, html, ref } from "../../ui.js";

const calls = {
  song: "鸣唱",
  call: "鸣叫",
  "flight call": "飞行叫声",
  "alarm call": "警戒叫声",
  "begging call": "乞食叫声",
  drumming: "啄击声",
  "display call": "求偶叫声",
};

export function birdRecordings(rows, name) {
  if (!rows?.length) return "";
  return renderTemplate("pages/atlas/bird-recordings.html#recordings", {
    length: rows.length,
    rows: rows
      .map((row) => {
        const kind = (row.behavior || "")
          .split(/,\s*/)
          .filter(Boolean)
          .map((b) => calls[b.toLowerCase()] || b)
          .join("、");
        const meta = [kind, row.country, row.recorded_on].filter(Boolean).join(" · ");
        const license = row.license_name || "";
        const credit = (row.credit || "").replace(" · " + license, "");
        return renderTemplate("pages/atlas/bird-recordings.html#recording", {
          name: html(name),
          sampleLink: ref("#item/" + Number(row.sample_id), row.source_code),
          meta: meta
            ? renderTemplate("pages/atlas/bird-recordings.html#recording-metadata", {
                meta: html(meta),
              })
            : "",
          audioLabel: html(name + " " + row.source_code),
          asset_id: Number(row.asset_id),
          credit: html(credit),
          originalRecording: ext(row.source_url, "原始录音"),
          licenseLink: ext(row.license_url, license),
          taxonomyLink:
            row.taxonomy_url && row.matched_latin
              ? " · " + ext(row.taxonomy_url, row.matched_latin)
              : "",
        });
      })
      .join(""),
  });
}
