package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Workflows {
  final Store st;
  final Accounts users;
  final Fieldwork field;

  private final ExpertCases expertCases;

  Workflows(Store st, Accounts users, Fieldwork field, ExpertCases expertCases) {
    this.expertCases = expertCases;
    this.st = st;
    this.users = users;
    this.field = field;
  }

  @Transactional
  @Tracked
  public Item reviewResult(Actor actor, long id, Values input) {
    actor.requireLogin();
    Item original = st.locked(id);
    if (original.ownerId != actor.id()) throw Problem.forbidden();
    Problem.check("identify".equals(original.kind), "须从识别结果申请复核");
    st.expect(original, "成功");
    Long observationId = null;
    for (var row :
        st.db()
            .queryForList(
                "select id,cast(attrs as varchar) attrs from item where owner_id=? and"
                    + " kind='observation' and task_id is null and state in ('已提交','已通过','需补正') and"
                    + " not deleted order by id desc",
                actor.id())) {
      if (Objects.equals(Values.parse(row.get("attrs").toString()).id("identifyId"), id)) {
        observationId = ((Number) row.get("id")).longValue();
        break;
      }
    }
    if (observationId != null) {
      var previous =
          st.db()
              .queryForList(
                  "select id from item where kind='review' and parent_id=? and owner_id=? and not"
                      + " deleted order by id desc limit 1",
                  Long.class,
                  observationId,
                  actor.id());
      if (!previous.isEmpty()) return st.visible(actor, previous.get(0), "review");
    }
    String background = input.need("body", 4000);
    if (observationId == null) {
      Values observation =
          Values.of(
              "identifyId",
              id,
              "title",
              original.category + "观察",
              "date",
              input.need("date", 10),
              "quantity",
              input.integer("quantity", 1, 1, 100000),
              "habitat",
              input.need("habitat", 250),
              "locationLabel",
              input.text("locationLabel", 250),
              "body",
              background,
              "speciesId",
              original.speciesId,
              "assetId",
              original.assetId,
              "files",
              List.of(original.assetId));
      observationId = field.observation(actor, observation, null).id;
    }
    return create(
        actor,
        "review",
        Values.of(
            "parentId", observationId, "assigneeId", input.id("assigneeId"), "body", background));
  }

  /**
   * RecordController.create 将路径里的 kind 与表单字段交到这里。项目和分区交 Fieldwork.saveArea，
   * 任务交 Fieldwork.draft，观察交 Fieldwork.observation，其他记录在下面按类型保存。
   */
  @Transactional
  @Tracked
  public Item create(Actor a, String kind, Values v) {
    a.requireLogin();
    Long file = v.id("assetId");
    st.validateFile(a, file);
    if (Set.of("area", "zone", "project").contains(kind)) return field.saveArea(a, kind, v, null);
    if (kind.equals("task")) return field.draft(a, v, null);
    if (kind.equals("observation")) return field.observation(a, v, null);
    if (kind.equals("flight")) return field.flight(a, v);
    Item r = st.row(a, kind, v.text("title", 230), "草稿");
    r.body = v.text("body", 14000);
    r.assetId = file;
    switch (kind) {
      case "unit", "article", "setting" -> {
        a.require("ADMIN", "SUPER");
        r.title = v.need("title", 230);
        r.state = "有效";
        r.publicView = !kind.equals("setting");
        r.category = v.text("category", 40);
        r.details(v.only("source", "keywords", "mode"));
      }
      case "individual" -> {
        r.title = v.need("title", 100);
        Problem.check(
            file != null
                && st.db()
                    .queryForObject("select mime from asset where id=?", String.class, file)
                    .startsWith("image/"),
            "请上传个体照片");
        Item sp = st.visible(a, v.requireId("speciesId"), "species");
        Problem.check("动物".equals(sp.category), "个体比对用于动物");
        r.speciesId = sp.id;
        r.state = "已登记";
        r.uniqueKey = "individual:" + a.id() + ":" + r.title;
      }
      case "favorite", "like", "bookmark" -> {
        Item target =
            st.visible(a, v.requireId("parentId"), kind.equals("favorite") ? "species" : "post");
        if (!kind.equals("favorite")) {
          target = st.locked(target.id);
          st.expect(target, "已发布");
          Problem.check(target.publicView, "本帖未公开");
        }
        r.title = target.title;
        r.parentId = target.id;
        r.uniqueKey = kind + ":" + a.id() + ":" + target.id;
        r.state = "有效";
        if (kind.equals("favorite")) r.speciesId = target.id;
      }
      case "sample" -> {
        Long sp = v.id("speciesId");
        if (sp != null) st.visible(a, sp, "species");
        return st.sample(a, v.requireId("assetId"), sp, null, v.need("title", 200));
      }
      case "post" -> {
        r.title = v.need("title", 200);
        r.body = v.need("body", 10000);
        r.category = v.need("category", 30);
        Problem.check(Set.of("观察笔记", "科普分享", "求鉴定").contains(r.category), "未知帖子分类");
        r.state = v.flag("draft") ? "草稿" : "待审核";
        if (v.id("observationId") != null) {
          Item o = st.visible(a, v.requireId("observationId"), "observation");
          st.own(a, o);
          r.details(v.only("observationId"));
        }
      }
      case "comment", "report" -> {
        Item p = st.visible(a, v.requireId("parentId"), "post");
        p = st.locked(p.id);
        st.expect(p, "已发布");
        Problem.check(p.publicView, "本帖未公开");
        r.parentId = p.id;
        r.title = p.title;
        r.body = v.need("body", 2000);
        r.state = kind.equals("report") ? "待处理" : "已发布";
        r.publicView = kind.equals("comment");
      }
      case "question" -> {
        r.title = v.need("title", 200);
        r.body = v.need("body", 10000);
        r.state = "待分配";
        r.category = v.text("category", 80);
        r.details(v.only("preferredExpert", "messageId", "observationId"));
        if (v.id("messageId") != null) {
          Item answer = st.visible(a, v.requireId("messageId"), "message");
          st.own(a, answer);
          Values details = r.getDetails();
          details.put("originalAnswer", answer.body);
          details.put("referenceId", answer.getDetails().id("referenceId"));
          r.details(details);
        }
        if (v.id("observationId") != null) {
          Item ob = st.visible(a, v.requireId("observationId"), "observation");
          st.own(a, ob);
          r.parentId = ob.id;
        }
      }
      case "review" -> {
        Item ob = st.visible(a, v.requireId("parentId"), "observation");
        st.own(a, ob);
        st.expect(ob, "已提交", "已通过", "需补正");
        r.title = "鉴定 · " + ob.title;
        r.parentId = ob.id;
        r.state = "待分配";
        r.speciesId = ob.speciesId;
        r.uniqueKey = "openReview:" + ob.id;
        if (v.id("assigneeId") != null) {
          Actor e = users.get(v.requireId("assigneeId"));
          Problem.check(e.is("EXPERT", "SUPER"), "需要已认证专家");
          r.assigneeId = e.id();
          r.state = "待接收";
        }
      }
      case "expertApplication" -> {
        r.title = v.need("title", 100);
        r.body = v.need("body", 4000);
        Problem.check(file != null, "请上传证明确认材料");
        r.state = "待审核";
        r.uniqueKey = "expertApplication:" + a.id();
      }
      case "suggestion" -> {
        a.require("EXPERT", "SUPER");
        Item sp = st.visible(a, v.requireId("speciesId"), "species");
        r.speciesId = sp.id;
        r.title = sp.title + " · 条目建议";
        r.body = v.need("body", 4000);
        r.state = "待审核";
      }
      case "relation" -> {
        a.require("ADMIN", "SUPER");
        Item sp = st.raw(v.requireId("speciesId"), "species");
        r.speciesId = sp.id;
        r.title = v.need("title", 180);
        r.category = v.need("category", 60);
        r.state = "有效";
        r.publicView = true;
        r.details(v.only("source", "target"));
      }
      default -> throw Problem.bad("此模块使用专用操作");
    }
    st.create(r);
    if ("relation".equals(r.kind)) DomainLinks.relation(st, r);
    if (kind.equals("post")) CommunityPublishing.saveMedia(st, a, r, v.ids("files"));
    else st.attach(a, r, v.ids("files"));
    if (kind.equals("comment")) CommunityPublishing.comment(st, r, v.id("replyTo"));
    if (Set.of("favorite", "like", "bookmark").contains(kind))
      CommunityPublishing.recordReaction(st, r);
    if (r.assigneeId != null) st.notify(r.assigneeId, r, "待接收：" + r.title);
    return r;
  }

  /**
   * RecordController.edit 传来的 id 用于读取原记录，version 用于发现并发编辑。
   * 原记录的 kind 决定把字段交给哪个分支。
   */
  @Transactional
  @Tracked
  public Item edit(Actor a, long id, Values v) {
    a.requireLogin();
    Item r = st.locked(id);
    if (v.id("version") != null && v.id("version") != r.version)
      throw Problem.conflict("记录已更新，请刷新");
    if (Set.of("project", "area", "zone").contains(r.kind)) return field.saveArea(a, r.kind, v, r);
    if (r.kind.equals("task")) return field.draft(a, v, r);
    if (r.kind.equals("observation")) return field.observation(a, v, r);
    if (r.kind.equals("individual")) {
      st.own(a, r);
      r.title = v.need("title", 100);
      r.assetId = v.requireId("assetId");
      st.validateFile(a, r.assetId);
      Problem.check(
          st.db()
              .queryForObject("select mime from asset where id=?", String.class, r.assetId)
              .startsWith("image/"),
          "请上传个体照片");
      Item sp = st.visible(a, v.requireId("speciesId"), "species");
      Problem.check("动物".equals(sp.category), "个体比对用于动物");
      r.speciesId = sp.id;
      r.uniqueKey = "individual:" + r.ownerId + ":" + r.title;
      r.body = v.text("body", 2000);
      st.mapper().update(r);
      r.version++;
      return r;
    }
    if (r.kind.equals("post")) {
      st.own(a, r);
      if (r.state.equals("已发布")) {
        if (!v.containsKey("files") && !v.containsKey("assetId")) {
          v.put("assetId", r.assetId);
          v.put("files", st.attachments(r.id));
        }
        if (!v.containsKey("observationId"))
          v.put("observationId", r.getDetails().id("observationId"));
        Item draft = create(a, "post", v);
        Values revision = draft.getDetails();
        revision.put("revisesVersion", r.version);
        draft.details(revision);
        draft.parentId = r.id;
        st.mapper().update(draft);
        return draft;
      }
      st.expect(r, "草稿", "退回修改");
      r.title = v.need("title", 200);
      r.body = v.need("body", 10000);
      r.category = v.need("category", 30);
      Problem.check(Set.of("观察笔记", "科普分享", "求鉴定").contains(r.category), "未知帖子分类");
      if (v.containsKey("assetId") || v.containsKey("files")) {
        r.assetId = v.id("assetId");
        st.validateFile(a, r.assetId);
        CommunityPublishing.saveMedia(st, a, r, v.ids("files"));
      }
      if (v.containsKey("observationId")) {
        Long obs = v.id("observationId");
        if (obs != null) st.own(a, st.visible(a, obs, "observation"));
        Values metadata = r.getDetails();
        metadata.put("observationId", obs);
        r.details(metadata);
      }
      st.state(a, r, v.flag("draft") ? "草稿" : "待审核", "修改稿");
      return r;
    }
    if (r.kind.equals("sample")) {
      if (!st.removable(a, r)) throw Problem.forbidden();
      r.speciesId = v.id("speciesId");
      if (r.speciesId != null) st.raw(r.speciesId, "species");
      r.title = v.need("title", 200);
    } else {
      a.require("ADMIN", "SUPER");
      Problem.check(
          Set.of("article", "unit", "setting", "relation", "species").contains(r.kind),
          "该记录不可直接编辑");
      r.title = v.need("title", 230);
      r.body = v.text("body", 12000);
      Values d = r.getDetails();
      d.putAll(v.only("source", "habitat", "traits", "keywords"));
      if ("relation".equals(r.kind)) {
        r.category = v.need("category", 60);
        r.speciesId = st.raw(v.requireId("speciesId"), "species").id;
        d.put("target", r.title);
      }
      r.details(d);
    }
    if ("relation".equals(r.kind)) DomainLinks.relation(st, r);
    if (r.kind.equals("setting")) {
      Values d = r.getDetails();
      for (String setting : List.of("identifyEnabled", "chatEnabled"))
        if (v.containsKey(setting)) {
          st.db()
              .update(
                  "merge into app_setting(name,setting_value) key(name) values(?,?)",
                  setting,
                  String.valueOf(v.flag(setting)));
          d.put(setting, v.flag(setting));
        }
      r.details(d);
    }
    st.mapper().update(r);
    return r;
  }

  /**
   * RecordController.act 从 URL 取得 id、cmd，从请求体取得 v。先查询记录本身的 kind，
   * 再决定同名的 approve、return 等按钮应该修改哪一种业务状态。
   */
  @Transactional
  @Tracked
  public Item act(Actor a, long id, String cmd, Values v) {
    a.requireLogin();
    st.visible(a, id);
    Item r = st.locked(id);
    String reason = v.text("reason", 1200);
    Long file = v.id("assetId");
    st.validateFile(a, file);
    if (r.kind.equals("post") && cmd.equals("unlike")) {
      st.db()
          .update(
              "delete from user_reaction where user_id=? and target_id=? and reaction_type='like'",
              a.id(),
              r.id);
      st.db()
          .update(
              "update item set deleted=true,unique_key=null where unique_key=? and owner_id=?",
              "like:" + a.id() + ":" + r.id,
              a.id());
      return r;
    }
    if (Set.of("area", "zone").contains(r.kind)) {
      st.manager(a, r.unitId);
      Problem.check(Set.of("disable", "enable").contains(cmd), "无效区域操作");
      st.state(a, r, cmd.equals("disable") ? "已停用" : "有效", v.need("reason", 800));
      return r;
    }
    if (r.kind.equals("task")) {
      // 任务按钮的 reason 等字段交 Fieldwork.transition。该方法维护任务、当前计划以及验收状态。
      field.transition(a, r, cmd, v);
      return r;
    }
    if (Set.of("post", "report", "expertApplication", "suggestion").contains(r.kind)) {
      a.require("ADMIN", "SUPER");
      if (r.kind.equals("report")) {
        st.expect(r, "待处理");
        Problem.check(cmd.equals("resolve"), "未知举报操作");
        st.state(a, r, "已处理", v.need("reason", 800));
      } else if (cmd.equals("hide") && r.kind.equals("post")) {
        st.expect(r, "已发布");
        r.publicView = false;
        st.state(a, r, "已下架", v.need("reason", 800));
      } else {
        st.expect(r, "待审核");
        if (cmd.equals("approve")) {
          if (r.kind.equals("post")) {
            if (r.parentId != null) {
              Item original = st.locked(r.parentId);
              st.expect(original, "已发布");
              Values metadata = r.getDetails();
              Long baseVersion = metadata.id("revisesVersion");
              if (baseVersion != null && baseVersion != original.version)
                throw Problem.conflict("原帖已经更新，请退回后重新修订");
              metadata.remove("revisesVersion");
              original.details(metadata);
              original.title = r.title;
              original.body = r.body;
              original.assetId = r.assetId;
              original.category = r.category;
              CommunityPublishing.publishRevision(st, r, original);
              original.publicView = true;
              st.state(a, original, "已发布", "审核修订 " + r.id);
              r.deleted = true;
            } else {
              r.publicView = true;
              st.db()
                  .update(
                      "update community_post set published_at=current_timestamp where post_id=?",
                      r.id);
            }
          }
          if (r.kind.equals("expertApplication")) {
            Actor applicant = users.get(r.ownerId);
            Problem.check(applicant.is("USER", "EXPERT"), "当前角色不适用专家申请");
            users.authorize(a, r.ownerId, Values.of("role", "EXPERT"));
          }
          if (r.kind.equals("suggestion")) {
            Item sp = st.locked(r.speciesId);
            String previous = KnowledgeEvidence.snapshot(sp);
            Values d = sp.getDetails();
            d.put("expertNote", r.body);
            sp.details(d);
            st.mapper().update(sp);
            KnowledgeEvidence.changed(st, sp, a, previous);
          }
          st.state(a, r, r.kind.equals("post") ? "已发布" : "已通过", "审核通过");
        } else if (cmd.equals("return")) {
          r.uniqueKey = null;
          st.state(a, r, "退回修改", v.need("reason", 800));
        } else throw Problem.bad("未知审核操作");
      }
      st.notify(r.ownerId, r, r.title + " · " + r.state + " " + reason);
      return r;
    }
    if (r.kind.equals("identify") && cmd.equals("correct")) {
      st.own(a, r);
      st.expect(r, "成功");
      Problem.check("无人机目标计数".equals(r.category), "仅计数结果可校正");
      Problem.check(v.get("boxes") instanceof List<?>, "请提交标注框");
      List<?> boxes = (List<?>) v.get("boxes");
      Problem.check(boxes.size() <= 300, "标注最多300框");
      for (Object box : boxes) {
        Problem.check(box instanceof List<?> && ((List<?>) box).size() == 4, "标注框应有四个数");
        List<?> b = (List<?>) box;
        double x = Geo.value(b.get(0)),
            y = Geo.value(b.get(1)),
            w = Geo.value(b.get(2)),
            h = Geo.value(b.get(3));
        Problem.check(
            x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001,
            "标注框越出图像");
      }
      Problem.check(r.version == v.integer("version", -1, 0, Integer.MAX_VALUE), "结果已更新，请重新打开");
      Values d = r.getDetails();
      d.put("correctedBoxes", boxes);
      d.put("correctedCount", boxes.size());
      d.put("correctedBy", a.name());
      r.details(d);
      st.state(a, r, r.state, v.need("reason", 500));
      return r;
    }
    if (r.kind.equals("notice")) {
      st.own(a, r);
      Problem.check(cmd.equals("read"), "未知通知操作");
      st.state(a, r, "已读", "");
      return r;
    }
    if (r.kind.equals("observation") && cmd.equals("return")) {
      // 此处的 id 是单条观察记录。Fieldwork.returnObservation 保存退回理由并将该条观察转为需补正。
      field.returnObservation(a, r, v);
      return r;
    }
    if (r.kind.equals("observation") && cmd.equals("exception")) {
      Item t = st.locked(r.taskId);
      st.manager(a, t.unitId);
      st.expect(t, "进行中", "需补正", "待验收");
      Values d = r.getDetails();
      Problem.check(!d.flag("verified") && !d.flag("exceptionApproved"), "无需处理该例外");
      String why = v.need("reason", 800);
      d.put("exceptionApproved", true);
      d.put("exceptionReason", why);
      d.put("exceptionActor", a.name());
      r.details(d);
      st.state(a, r, r.state, why);
      return r;
    }
    // 问题或复核单的 id、操作、理由及附件交 ExpertCases.transition，返回更新后的工单给详情页。
    return expertCases.transition(a, r, cmd, v, reason, file);
  }
}
