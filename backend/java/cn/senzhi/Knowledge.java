package cn.senzhi;

import cn.senzhi.ai.OllamaClient;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class Knowledge {
  private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(Knowledge.class);
  final Store st;
  private final ConversationService conversations;
  private final RecognitionGateway model;
  private final SpecimenModel specimens;
  private final VisualRecognition vision;
  private final TransactionTemplate transactions;

  Knowledge(
      Store st,
      ConversationService conversations,
      RecognitionGateway model,
      SpecimenModel specimens,
      VisualRecognition vision,
      TransactionTemplate transactions) {
    this.st = st;
    this.conversations = conversations;
    this.model = model;
    this.specimens = specimens;
    this.vision = vision;
    this.transactions = transactions;
  }

  boolean enabled(String name) {
    return st
        .db()
        .queryForList("select setting_value from app_setting where name=?", String.class, name)
        .stream()
        .noneMatch("false"::equals);
  }

  @Tracked
  public Item ask(Actor actor, Values input) {
    actor.requireLogin();
    if (!enabled("chatEnabled")) throw Problem.conflict("管理员已暂停本地问答服务");
    return conversations.ask(actor, input);
  }

  Values guestExample(String type, String category) {
    Problem.check(Set.of("image", "audio").contains(type), "不支持的样本类型");
    if (!enabled("identifyEnabled")) throw Problem.conflict("样本预览已暂停");
    boolean audio = type.equals("audio");
    String mode = audio ? "声音辨识" : category.isEmpty() ? "动物识别" : category;
    Problem.check(audio || Set.of("动物识别", "植物识别", "动物个体比对", "无人机目标计数").contains(mode), "未知图像任务类型");
    String group = mode.equals("植物识别") ? "植物" : "动物";
    String preferred = audio ? "大山雀" : group.equals("植物") ? "银杏" : "鸳鸯";
    var rows =
        st.db()
            .queryForList(
                """
select p.asset_id,p.species_id,s.title species_name,p.title,f.filename,f.mime,f.bytes,f.credit,f.source_url
from item p join item s on p.species_id=s.id join asset f on f.id=p.asset_id
where p.kind='sample' and p.public_view and not p.deleted and not s.deleted and s.public_view
and exists(select 1 from local_media lm where lm.asset_id=f.id)
and p.category=? and s.category=?
and (?=false or exists(select 1 from bird_recording b where b.sample_id=p.id and b.asset_id=f.id and b.active))
order by case when s.title=? then 0 else 1 end,p.id limit 1
""",
                audio ? "音频" : "图像", group, audio, preferred);
    if (rows.isEmpty()) throw Problem.missing();
    var sample = rows.get(0);
    Item preview = new Item("identify", mode, "成功", 0);
    preview.assetId = ((Number) sample.get("asset_id")).longValue();
    preview.category = mode;
    Values d = Values.of("mode", "样本预览", "source", "馆藏样本编号");
    simulate(Actor.guest(), preview, d);
    return Values.of(
        "sample",
        sample,
        "mode",
        d.str("mode"),
        "score",
        0.87,
        "method",
        d.str("source"),
        "result",
        preview);
  }

  Values history(Actor actor, String query, int page) {
    actor.requireLogin();
    Problem.check(query.length() <= 200 && page >= 1 && page <= 100000, "会话查询范围无效");
    String scope =
        " from item s where s.kind='session' and s.owner_id=? and not s.deleted and"
            + " (locate(lower(?),lower(s.title))>0 or exists (select 1 from item m where m.parent_id=s.id"
            + " and m.kind='message' and m.category='用户' and not m.deleted and locate(lower(?),lower(m.body))>0))";
    Long total =
        st.db().queryForObject("select count(*)" + scope, Long.class, actor.id(), query.strip(), query.strip());
    var rows =
        st.db()
            .queryForList(
                "select s.id,s.title,(select count(*) from item m where m.parent_id=s.id and"
                    + " m.kind='message' and not m.deleted) messages, coalesce((select"
                    + " max(m.created_at) from item m where m.parent_id=s.id and m.kind='message'"
                    + " and not m.deleted),s.created_at) last_at"
                    + scope
                    + " order by last_at desc,s.id desc limit 20 offset ?",
                actor.id(),
                query.strip(),
                query.strip(),
                (page - 1) * 20);
    return Values.of("rows", rows, "total", total, "page", page);
  }

  @Tracked
  public Item identify(Actor actor, Values input) {
    actor.requireLogin();
    String mode = input.need("category", 30);
    boolean canUseVision = Set.of("动物识别", "植物识别", "无人机目标计数").contains(mode);
    Problem.check(canUseVision || Set.of("动物个体比对", "声音辨识").contains(mode), "未知识别方式");
    String engine =
        input.str("engine").isEmpty() ? (canUseVision ? "vision" : "model") : input.str("engine");
    Problem.check(
        engine.equals("demo") || engine.equals("vision") && canUseVision
            || Set.of("model", "offline", "external").contains(engine) && !mode.equals("无人机目标计数"),
        "此任务不支持所选识别方式");
    Problem.check(!input.flag("testFailure") || engine.equals("demo"), "请先选择模拟识别，再测试超时");
    long file = input.requireId("assetId");
    st.validateFile(actor, file);
    String mime = st.db().queryForObject("select mime from asset where id=?", String.class, file);
    Problem.check(
        mime != null
            && (mode.equals("声音辨识") ? mime.startsWith("audio/") : mime.startsWith("image/")),
        "文件类型与任务不符");
    Values details = Values.of("mode", mode, "source", "识别服务");
    Item task =
        transactions.execute(
            tx -> {
              Item row = st.row(actor, "identify", mode, "待处理");
              row.assetId = file;
              row.category = mode;
              row.details(details);
              st.create(row);
              st.state(actor, row, "处理中", "");
              return row;
            });
    try {
      if (!enabled("identifyEnabled")) throw Problem.conflict("管理端已暂停识别服务");
      if (input.flag("testFailure")) throw Problem.conflict("模拟接口超时，可重新提交同一文件");
      // category 选择识别任务，engine 选择实现。vision 走 VisualRecognition.recognize，
      // 外部模型走 RecognitionGateway.predict，本地比对和识别走 SpecimenModel。各自结果汇入任务的 details。
      if (engine.equals("demo")) {
        details.put("mode", "样本预览");
        details.put("source", "馆藏样本编号");
        simulate(actor, task, details);
      } else if (engine.equals("vision"))
        details.putAll(vision.recognize(mode, vision.pixels(actor, file)));
      else if (engine.equals("external") || (engine.equals("model") && model.configured()))
        details.putAll(model.predict(actor, file, mode));
      else details.putAll(mode.equals("动物个体比对")
          ? specimens.matchIndividual(actor, file) : specimens.predict(actor, file, mode));
      if (!details.flag("needsReview")
          && details.get("candidates") instanceof List<?> rows
          && !rows.isEmpty()) task.speciesId = ((Values) rows.get(0)).id("id");
      else if (details.id("speciesId") != null) task.speciesId = details.id("speciesId");
    } catch (Problem | OllamaClient.Failure error) {
      details.put("error", error.getMessage());
    } catch (RuntimeException error) {
      LOG.error("Recognition task {} failed during inference", task.id, error);
      details.put("error", "识别过程意外中断，可重试本次任务");
    }
    details.put("finishedAt", java.time.LocalDateTime.now().toString());
    task.details(details);
    return transactions.execute(
        tx -> {
          if (details.containsKey("error")) st.state(actor, task, "失败", details.str("error"));
          else {
            st.state(actor, task, "成功", details.str("source"));
            DomainLinks.candidates(st, task);
          }
          return task;
        });
  }
  private void simulate(Actor a, Item t, Values d) {
    String mode = t.category;
    long file = t.assetId;
    String group = mode.equals("植物识别") ? "植物" : "动物";
    List<Item> options =
        st.mapper()
            .list(a, Values.of("kind", "species", "category", group, "publicOnly", true), 100, 0);
    Problem.check(!options.isEmpty(), "该类别还没有物种");
    int ix = (int) (file % options.size());
    var known =
        st.db()
            .queryForList(
                "select s.id from item p join item s on p.species_id=s.id where p.asset_id=? and"
                    + " p.kind='sample' and not p.deleted and p.public_view and s.category=? and"
                    + " not s.deleted",
                Long.class,
                file,
                group);
    Item first = known.isEmpty() ? options.get(ix) : st.raw(known.get(0), "species");
    Item second = options.get(ix);
    if (second.id.equals(first.id)) second = options.get((ix + 1) % options.size());
    t.speciesId = first.id;
    d.put(
        "candidates",
        List.of(
            Values.of(
                "id",
                first.id,
                "name",
                first.title,
                "latin",
                first.getDetails().str("latin"),
                "score",
                0.87),
            Values.of(
                "id",
                second.id,
                "name",
                second.title,
                "latin",
                second.getDetails().str("latin"),
                "score",
                0.43)));
    if (mode.equals("动物个体比对"))
      d.put("individual", "SZ-IND-" + String.format("%03d", file % 31 + 1));
    if (mode.equals("无人机目标计数")) {
      int n = (int) (file % 3) + 1;
      d.put("count", n);
      List<List<Double>> boxes = new ArrayList<>();
      for (int i = 0; i < n; i++) boxes.add(List.of(.08 + i * .29, .24, .18, .35));
      d.put("boxes", boxes);
    }
    t.details(d);
  }
}
