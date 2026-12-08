package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Component;

/** 按物种 ID 汇集介绍、生境、形态、馆藏、样本和收藏，供物种详情页读取。 */
@Component
public class SpeciesProfileQuery {
  private final Store store;
  private final Directory directory;
  private final MediaService media;

  SpeciesProfileQuery(Store store, Directory directory, MediaService media) {
    this.store = store;
    this.directory = directory;
    this.media = media;
  }

  void addTo(Actor viewer, Item species, Values result) {
    long id = species.id;
    var introduction =
        store
            .db()
            .queryForList(
                "select summary,url,attribution,license from species_reference where species_id=?"
                    + " and resource_type='物种介绍' and not archived order by id limit 1",
                id);
    if (!introduction.isEmpty()) result.put("introduction", introduction.get(0));
    result.put("profiles", directory.profiles(id));
    result.put("birdRecordings", BirdRecordings.forSpecies(store, id));
    result.put(
        "vouchers",
        store
            .db()
            .queryForList(
                "select name,url,attribution,license,summary from species_reference where"
                    + " species_id=? and not archived and resource_type in ('馆藏与分布记录','分类资料')"
                    + " order by id limit 3",
                id));
    if (species.assetId != null && !media.available(species.assetId)) species.assetId = null;
    if (species.assetId != null) {
      var cover = media.metadata(viewer, species.assetId);
      result.put(
          "cover",
          Values.of(
              "id",
              species.assetId,
              "credit",
              cover.get("credit"),
              "url",
              cover.get("source_url")));
    }
    result.put("evidence", KnowledgeEvidence.read(store, id));
    result.put("path", directory.path(id));
    result.put(
        "taxonomy",
        store
            .db()
            .queryForMap(
                "select latin,label,authority,external_key,cast(synonyms as varchar) aliases from"
                    + " directory_entry where id=?",
                id));
    result.put("links", store.mapper().relatedSpecies(id));
    result.put(
        "imageCount",
        store
            .mapper()
            .count(viewer, Values.of("kind", "sample", "speciesId", id, "category", "图像")));
    result.put(
        "audioCount",
        store
            .mapper()
            .count(viewer, Values.of("kind", "sample", "speciesId", id, "category", "音频")));
    result.put(
        "favorite",
        viewer.signedIn()
            ? store
                .db()
                .queryForList(
                    "select id from item where unique_key=? and not deleted",
                    Long.class,
                    "favorite:" + viewer.id() + ":" + id)
            : List.of());
  }
}
