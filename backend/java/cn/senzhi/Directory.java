package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Directory {
  final Store st;

  Directory(Store st) {
    this.st = st;
  }

  @Transactional
  @Tracked
  public Item maintain(Actor a, String kind, Values v, Long id) {
    a.require("ADMIN", "SUPER");
    boolean species = kind.equals("species");
    Item r = id == null ? st.row(a, kind, v.need("title", 180), "有效") : st.locked(id);
    String before = KnowledgeEvidence.snapshot(r);
    Problem.check(r.kind.equals(kind), "分类类型不符");
    String latin = v.need("latin", 190), rank = species ? "种" : v.need("rank", 10);
    List<String> ranks = List.of("界", "门", "纲", "目", "科", "属", "种");
    int level = ranks.indexOf(rank);
    Problem.check(level >= 0, "分类等级无效");
    Long parent = v.id("parentId");
    String lineage = "/", group = v.str("category");
    if (level > 0) {
      if (parent == null) throw Problem.bad("请选择上级分类");
      st.raw(parent, "taxon");
      var p =
          st.db()
              .queryForMap(
                  "select lineage,group_name,tax_rank from directory_entry where id=?", parent);
      Problem.check(
          ranks.indexOf(p.get("tax_rank")) < level && (!species || "属".equals(p.get("tax_rank"))),
          "上级分类等级不正确");
      lineage = (String) p.get("lineage");
      group = (String) p.get("group_name");
      Problem.check(id == null || !lineage.contains("/" + id + "/"), "分类不能形成环");
    } else {
      Problem.check(parent == null, "界节点没有父节点");
      group = latin.equals("Animalia") ? "动物" : latin.equals("Plantae") ? "植物" : group;
      Problem.check(Set.of("动物", "植物").contains(group), "仅维护动物界和植物界");
    }
    if (id != null && !Objects.equals(parent, r.parentId))
      Problem.check(
          st.db()
                  .queryForObject(
                      "select count(*) from item where parent_id=? and not deleted", Long.class, id)
              == 0,
          "有下级或已关联物种的节点不能直接迁移");
    if (st.db()
            .queryForObject(
                "select count(*) from directory_entry d join item i on i.id=d.id where not"
                    + " i.deleted and lower(d.latin)=lower(?) and d.group_name=? and d.tax_rank=?"
                    + " and d.id<>?",
                Long.class,
                latin,
                group,
                rank,
                id == null ? -1 : id)
        > 0) throw Problem.conflict("同一类群和等级下已存在该学名");
    String oldPath =
        id == null
            ? ""
            : st.db()
                .queryForObject("select lineage from directory_entry where id=?", String.class, id);
    r.title = v.need("title", 180);
    r.body = v.text("body", 6500);
    r.parentId = parent;
    r.category = species ? group : rank;
    r.publicView = true;
    Values d = r.getDetails();
    d.putAll(v.only("habitat", "traits", "source", "latin", "rank"));
    d.put("source", v.need("source", 1200));
    r.details(d);
    if (id == null) {
      st.create(r);
      st.db()
          .update(
              "insert into directory_entry(id,latin,label,tax_rank,lineage,group_name,synonyms)"
                  + " values(?,?,?,?,?,?,?)",
              r.id,
              latin,
              r.title,
              rank,
              lineage + r.id + "/",
              group,
              "");
    } else {
      st.mapper().update(r);
      st.db()
          .update(
              "update directory_entry set latin=?,label=?,tax_rank=?,lineage=?,group_name=? where"
                  + " id=?",
              latin,
              r.title,
              rank,
              lineage + r.id + "/",
              group,
              id);
    }
    if (species && !oldPath.equals(lineage + r.id + "/")) {
      if (!oldPath.isEmpty()) adjust(oldPath, -1);
      adjust(lineage, 1);
    }
    if (species && id != null) KnowledgeEvidence.changed(st, r, a, before);
    if (species) AtlasEnrichment.refreshCoverage(st, r.id);
    st.audit().event(a, "维护分类资料", kind, r.id, null, r.state, latin);
    return r;
  }

  void adjust(String path, int delta) {
    for (String x : path.split("/"))
      if (!x.isBlank())
        st.db()
            .update(
                "update directory_entry set child_count=child_count+? where id=? and tax_rank<>'种'",
                delta,
                Long.valueOf(x));
  }

  Values tree(Values in) {
    Long parent = in.id("parent");
    String query = in.text("q", 120);
    String where;
    List<Object> params = new ArrayList<>();
    if (!query.isEmpty()) {
      where =
          "(lower(d.label) like ? or lower(d.latin) like ? or lower(d.synonyms) like ? or"
              + " lower(d.alternate_names) like ?)";
      params.add("%" + query.toLowerCase(Locale.ROOT) + "%");
      params.add("%" + query.toLowerCase(Locale.ROOT) + "%");
      params.add("%" + query.toLowerCase(Locale.ROOT) + "%");
      params.add("%" + query.toLowerCase(Locale.ROOT) + "%");
    } else {
      where = parent == null ? "i.parent_id is null" : "i.parent_id=?";
      if (parent != null) params.add(parent);
    }
    int size = in.integer("size", 36, 1, 100), page = in.integer("page", 1, 1, 1000000);
    String from =
        " from directory_entry d join item i on i.id=d.id where not i.deleted and " + where;
    long total = st.db().queryForObject("select count(*)" + from, Long.class, params.toArray());
    String order = "d.tax_rank='种',d.latin,d.id";
    Long focus = in.id("focus");
    if (focus != null && query.isEmpty()) {
      var args = new ArrayList<>(params);
      args.add(focus);
      var hit =
          st.db()
              .queryForList(
                  "select d.id,d.latin,d.tax_rank" + from + " and d.id=?", args.toArray());
      if (!hit.isEmpty()) {
        var row = hit.get(0);
        var prior = new ArrayList<>(params);
        prior.addAll(List.of("种".equals(row.get("tax_rank")), row.get("latin"), focus));
        long before =
            st.db()
                .queryForObject(
                    "select count(*)" + from + " and (d.tax_rank='种',d.latin,d.id)<(?,?,?)",
                    Long.class,
                    prior.toArray());
        page = (int) (before / size) + 1;
      }
    }
    page = Math.min(page, Math.max(1, (int) ((total + size - 1) / size)));
    if (!query.isEmpty()) {
      order = "case when lower(d.label)=? or lower(d.latin)=? then 0 else 1 end," + order;
      params.addAll(List.of(query.toLowerCase(Locale.ROOT), query.toLowerCase(Locale.ROOT)));
    }
    params.add(size);
    params.add((page - 1) * size);
    var rows =
        st.db()
            .queryForList(
                "select d.id,d.latin,d.label,d.tax_rank rank,d.lineage,d.child_count"
                    + " amount,i.parent_id parent,d.group_name"
                    + from
                    + " order by "
                    + order
                    + " limit ? offset ?",
                params.toArray());
    return Values.of("rows", rows, "total", total, "page", page, "size", size);
  }

  // AtlasController.searchSpecies 传来的筛选交给下面的 SQL。taxonId 用来限定分类分支，
  // q 用来筛名称。返回的 rows 与 total 分别供图鉴列表显示当前页和计算页数。
  Values search(Values in) {
    StringBuilder filter = new StringBuilder(" where d.tax_rank='种' and not i.deleted");
    List<Object> p = new ArrayList<>();
    if (in.id("taxonId") != null) {
      String path =
          st.db()
              .queryForObject(
                  "select lineage from directory_entry where id=?",
                  String.class,
                  in.requireId("taxonId"));
      filter.append(" and d.lineage like ?");
      p.add(path + "%");
    }
    if (!in.str("q").isBlank()) {
      String q = "%" + in.text("q", 120).toLowerCase(Locale.ROOT) + "%";
      filter.append(
          " and (lower(d.label) like ? or lower(d.latin) like ? or lower(d.synonyms) like ? or"
              + " lower(d.alternate_names) like ?)");
      p.addAll(List.of(q, q, q, q));
    }
    if (!in.str("category").isEmpty()) {
      filter.append(" and d.group_name=?");
      p.add(in.str("category"));
    }
    filter.append(
        switch (in.str("coverage")) {
          case "full" ->
              " and d.has_intro and d.has_habitat and d.has_morphology and lm.asset_id is not null";
          case "intro" -> " and d.has_intro";
          case "habitat" -> " and d.has_habitat";
          case "morphology" -> " and d.has_morphology";
          case "photo" -> " and lm.asset_id is not null";
          case "audio" -> " and d.id in (select b.species_id " + BirdRecordings.PUBLIC_SAMPLES + ")";
          case "pending" ->
              " and not(d.has_intro or d.has_habitat or d.has_morphology) and lm.asset_id is null";
          default -> "";
        });
    int size = in.integer("size", 10, 1, 100);
    String from = " from directory_entry d join item i on i.id=d.id left join local_media lm on lm.asset_id=i.asset_id" + filter;
    long n = st.db().queryForObject("select count(*)" + from, Long.class, p.toArray());
    int page =
        Math.min(in.integer("page", 1, 1, 1000000), Math.max(1, (int) ((n + size - 1) / size)));
    String order =
        switch (in.str("sort")) {
          case "name" -> "d.label,d.id";
          case "old" -> "d.id";
          case "updated" -> "i.updated_at desc,d.id";
          default -> "case when lm.asset_id is null then 1 else 0 end,d.id";
        };
    if (!in.str("q").isBlank()) {
      order = "case when lower(d.label)=? or lower(d.latin)=? then 0 else 1 end," + order;
      String exact = in.text("q", 120).toLowerCase(Locale.ROOT);
      p.addAll(List.of(exact, exact));
    }
    p.add(size);
    p.add((page - 1) * size);
    var result =
        st.db()
            .query(
                "select d.id,lm.asset_id available_cover,d.has_intro,d.has_habitat,d.has_morphology,exists(select 1 "
                    + BirdRecordings.PUBLIC_SAMPLES + " and b.species_id=d.id) as has_audio"
                    + from
                    + " order by "
                    + order
                    + " limit ? offset ?",
                (rs, row) -> {
                  Item item = st.mapper().one(rs.getLong("id"));
                  if (rs.getObject("available_cover") == null) item.assetId = null;
                  var flags = item.getDetails();
                  flags.put("hasIntro", rs.getBoolean("has_intro"));
                  flags.put("hasHabitat", rs.getBoolean("has_habitat"));
                  flags.put("hasMorphology", rs.getBoolean("has_morphology"));
                  flags.put("hasAudio", rs.getBoolean("has_audio"));
                  item.details(flags);
                  return item;
                },
                p.toArray());
    return Values.of("rows", result, "total", n, "page", page, "size", size);
  }

  List<Map<String, Object>> path(long id) {
    var data = st.db().queryForList("select lineage from directory_entry where id=?", id);
    if (data.isEmpty()) return List.of();
    List<Map<String, Object>> out = new ArrayList<>();
    for (String n : data.get(0).get("lineage").toString().split("/"))
      if (!n.isBlank())
        out.add(
            st.db()
                .queryForMap(
                    "select d.id,d.label,d.latin,d.tax_rank rank,i.parent_id parent,d.child_count"
                        + " amount,d.lineage,d.taxon_url,d.label_source from directory_entry d join item i on"
                        + " i.id=d.id where d.id=?",
                    Long.valueOf(n)));
    return out;
  }

  List<Map<String, Object>> profiles(long id) {
    var profiles =
        st.db()
            .queryForList(
                """
select id,profile_code,name,matched_name,vernacular,summary,habitat,morphology,url,attribution,license,basis,citations,simplified_display
from species_reference where species_id=? and not archived and (profile_code is not null or resource_type='物种介绍')
order by case profile_code when 'parks' then 0 when 'wiki' then 1 when 'avonet' then 2 when 'fishbase' then 3
    when 'gift' then 4 else 5 end,id
""",
                id);
    for (var row : profiles) {
      String ids = Objects.toString(row.remove("citations"), "");
      if (ids.isBlank()) continue;
      var keys = Arrays.stream(ids.split(",")).map(Integer::valueOf).toList();
      row.put(
          "bibliography",
          st.db()
              .queryForList(
                  "select citation from atlas_bibliography where id in ("
                      + String.join(",", Collections.nCopies(keys.size(), "?"))
                      + ") order by id",
                  String.class,
                  keys.toArray()));
    }
    return profiles;
  }

  Values references(long id, Values in) {
    int size = in.integer("size", 10, 1, 100);
    String q = "%" + in.text("q", 160).toLowerCase(Locale.ROOT) + "%";
    String filter =
        " from species_reference where species_id=? and not archived and (lower(name) like ? or"
            + " lower(summary) like ? or lower(habitat) like ? or lower(morphology) like ?)";
    long n = st.db().queryForObject("select count(*)" + filter, Long.class, id, q, q, q, q);
    int page =
        Math.min(in.integer("page", 1, 1, 1000000), Math.max(1, (int) ((n + size - 1) / size)));
    return Values.of(
        "rows",
        st.db()
            .queryForList(
                "select *"
                    + filter
                    + " order by case resource_type when '图鉴资料' then 0 when '物种介绍' then 1 when"
                    + " '物种影像与分布' then 2 else 3 end,id limit ? offset ?",
                id,
                q,
                q,
                q,
                q,
                size,
                (page - 1) * size),
        "total",
        n,
        "size",
        size,
        "page",
        page);
  }
}
