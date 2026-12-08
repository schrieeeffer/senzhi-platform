package cn.senzhi;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class NatureQuestions {
  private record Topic(String latin, String question, String field) {}
  record Suggestion(long speciesId, String species, String title, String body) {}

  private static final List<Topic> TOPICS = List.of(
      new Topic("Ginkgo biloba", "银杏叶的形状和叶脉有什么特点？", "traits"),
      new Topic("Aix galericulata", "怎样从羽色分辨雌雄鸳鸯？", "traits"),
      new Topic("Nelumbo nucifera", "荷花的叶柄连在叶片的什么位置？", "traits"),
      new Topic("Egretta garzetta", "在哪些水域容易观察到白鹭？", "habitat"));

  private static final String PUBLIC_SPECIES = """
      from directory_entry d join item i on i.id=d.id
      where d.tax_rank='种' and i.kind='species' and i.public_view and not i.deleted
      """;
  private final JdbcTemplate db;

  NatureQuestions(JdbcTemplate db) {
    this.db = db;
  }

  /**
   * chat.js 打开自然问答时读取推荐题。这里按公开物种检索图鉴并组装 Suggestion。title 用于题卡，
   * 游客选择后可读 body 及它关联的 speciesId。
   */
  @GetMapping("/api/chat/suggestions")
  public List<Suggestion> suggestions() {
    Map<Long, Suggestion> selected = new LinkedHashMap<>();
    for (Topic topic : TOPICS) {
      var matches = db.query("select i.id, i.title, i.attrs " + PUBLIC_SPECIES
              + " and d.latin=? order by i.id",
          (row, index) -> new Suggestion(row.getLong("id"), row.getString("title"),
              topic.question(), Values.parse(row.getString("attrs")).str(topic.field())),
          topic.latin());
      matches.stream().filter(s -> !s.body().isBlank()).findFirst()
          .ifPresent(s -> selected.put(s.speciesId(), s));
    }

    // 自建图鉴可能收录了别的物种，用已公开的物种介绍补足推荐。
    if (selected.size() < TOPICS.size()) {
      var others = db.query("select i.id, i.title, i.body " + PUBLIC_SPECIES
              + " and d.has_intro and length(trim(i.body)) > 0 order by d.id limit 4",
          (row, index) -> {
            String name = row.getString("title");
            return new Suggestion(row.getLong("id"), name, name + "有哪些特点？", row.getString("body"));
          });
      for (Suggestion s : others) {
        if (selected.size() == TOPICS.size()) break;
        selected.putIfAbsent(s.speciesId(), s);
      }
    }
    return List.copyOf(selected.values());
  }
}
