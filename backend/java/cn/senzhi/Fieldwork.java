package cn.senzhi;

import java.time.*;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.springframework.stereotype.Service;

@Service
public class Fieldwork {
  final Store st;
  final Accounts accounts;

  Fieldwork(Store st, Accounts accounts) {
    this.st = st;
    this.accounts = accounts;
  }

  Long unit(Actor a, Values v) {
    Long id = a.is("SUPER") ? v.id("unitId") : a.unitId();
    Problem.check(id != null, "请选择所属单位");
    st.manager(a, id);
    st.raw(id, "unit");
    return id;
  }

  Item saveArea(Actor a, String kind, Values v, Item old) {
    Long org = unit(a, v);
    Item r = old == null ? st.row(a, kind, v.need("title", 150), "有效") : old;
    if (old != null) {
      st.manager(a, r.unitId);
      Problem.check(Objects.equals(org, r.unitId), "作业区不可跨单位移动");
    }
    r.title = v.need("title", 150);
    r.body = v.text("body", 5000);
    r.unitId = org;
    if (kind.equals("project")) {
      List<Long> ids =
          v.containsKey("memberIds")
              ? v.ids("memberIds")
              : st.db()
                  .queryForList(
                      "select id from app_user where unit_id=? and role='WORKER' and active",
                      Long.class,
                      org);
      for (long id : ids) {
        Actor member = accounts.get(id);
        Problem.check(
            member.is("WORKER") && Objects.equals(member.unitId(), org), "项目成员须是本单位的作业人员");
      }
      if (old != null) {
        var busy =
            st.db()
                .queryForList(
                    "select distinct assignee_id from item where parent_id=? and kind='task' and"
                        + " not deleted and state not in ('已完成','已取消','已拒收','草稿')",
                    Long.class,
                    r.id);
        Problem.check(ids.containsAll(busy), "仍有执行中的任务，请先处理任务或保留原成员");
      }
      Values data = v.only("leader");
      Long leaderId = v.id("leaderId");
      if (leaderId == null && old != null) leaderId = old.assigneeId;
      if (leaderId == null && data.str("leader").isBlank() && Objects.equals(a.unitId(), org))
        leaderId = a.id();
      if (leaderId != null) {
        Actor leader = accounts.get(leaderId);
        Problem.check(
            Objects.equals(leader.unitId(), org) && leader.is("MANAGER", "WORKER"),
            "项目负责人须为本单位有效管理者或作业人员");
        r.assigneeId = leaderId;
        data.put("leader", leader.name());
      }
      data.put("memberIds", ids);
      data.put(
          "members", String.join("、", ids.stream().map(id -> accounts.get(id).name()).toList()));
      r.details(data);
      save(r, old);
      st.db().update("delete from project_member where project_id=?", r.id);
      for (long id : ids) st.db().update("insert into project_member values(?,?)", r.id, id);
      return r;
    }
    Item zoneParent = null;
    List<String> overlaps = List.of();
    if (kind.equals("zone")) {
      st.visible(a, v.requireId("areaId"), "area");
      Item parent = st.locked(v.requireId("areaId"));
      zoneParent = parent;
      Problem.check(Objects.equals(parent.unitId, org), "分区单位不一致");
      r.areaId = parent.id;
    }
    Polygon shape = Geo.polygon(v.get("boundary"));
    Coordinate center = Geo.xy(v.number("longitude"), v.number("latitude"));
    Problem.check(Geo.covers(shape, center), "中心点须在边界内");
    if (zoneParent != null) {
      Problem.check(Geo.polygon(zoneParent.getDetails().get("boundary")).covers(shape), "分区超出父作业区");
      overlaps = ZoneOverlap.confirm(st, zoneParent, r, shape, v.str("overlapConfirmation"));
    }
    if (old != null && kind.equals("area"))
      for (Item z : st.mapper().list(a, Values.of("kind", "zone", "areaId", r.id), 10000, 0))
        Problem.check(shape.covers(Geo.polygon(z.getDetails().get("boundary"))), "新边界未覆盖已有分区");
    r.details(
        v.only("boundary", "longitude", "latitude", "habitat", "district", "targets", "leader"));
    save(r, old);
    if (!overlaps.isEmpty())
      st.audit().event(a, "确认分区重叠", "zone", r.id, null, r.state, String.join("、", overlaps));
    st.db()
        .update(
            "insert into spatial_history(area_id,version,actor_id,geometry_payload)"
                + " values(?,?,?,?)",
            r.id,
            old == null ? 1 : r.version + 1,
            a.id(),
            r.attrs);
    return r;
  }

  Item save(Item r, Item old) {
    if (old == null) return st.create(r);
    st.mapper().update(r);
    return r;
  }

  Item draft(Actor a, Values v, Item old) {
    Item area = st.visible(a, v.requireId("areaId"), "area");
    st.manager(a, area.unitId);
    Item project = st.visible(a, v.requireId("projectId"), "project");
    Problem.check(Objects.equals(area.unitId, project.unitId), "项目与作业区单位不同");
    Item t = old == null ? st.row(a, "task", v.need("title", 170), "草稿") : old;
    if (old != null) {
      st.manager(a, t.unitId);
      st.expect(t, "草稿", "已拒收");
    }
    t.areaId = area.id;
    t.unitId = area.unitId;
    t.parentId = project.id;
    t.title = v.need("title", 170);
    t.body = v.need("body", 5000);
    t.assigneeId = v.requireId("assigneeId");
    Actor worker = accounts.get(t.assigneeId);
    Problem.check(
        worker.is("WORKER", "SUPER")
            && (worker.is("SUPER") || Objects.equals(worker.unitId(), t.unitId)),
        "执行人须是本单位作业人员");
    t.category = v.need("category", 30);
    Problem.check(Set.of("地面走查", "无人机巡查").contains(t.category), "请选择执行方式");
    t.speciesId = v.id("speciesId");
    if (t.speciesId != null) st.raw(t.speciesId, "species");
    LocalDate start = LocalDate.parse(v.need("start", 10)),
        end = LocalDate.parse(v.need("end", 10));
    Problem.check(!end.isBefore(start), "结束日期早于开始日期");
    Long zone = v.id("zoneId");
    if (zone != null)
      Problem.check(Objects.equals(st.visible(a, zone, "zone").areaId, area.id), "分区不属于选定区域");
    Values d =
        v.only(
            "zoneId",
            "start",
            "end",
            "priority",
            "requirements",
            "points",
            "route",
            "launch",
            "survey",
            "executionBoundary",
            "accuracy",
            "audioMin");
    d.put("planVersion", t.getDetails().integer("planVersion", 0, 0, 10000));
    t.details(d);
    return save(t, old);
  }

  void publish(Actor a, Item t) {
    st.manager(a, t.unitId);
    st.expect(t, "草稿", "已拒收");
    Values d = t.getDetails();
    Item area = st.raw(t.areaId, "area"),
        zone = d.id("zoneId") == null ? area : st.raw(d.requireId("zoneId"), "zone");
    Problem.check(area.state.equals("有效") && zone.state.equals("有效"), "区域或分区已停用");
    Actor worker = accounts.get(t.assigneeId);
    Problem.check(
        worker.is("SUPER")
            || st.db()
                    .queryForObject(
                        "select count(*) from project_member where project_id=? and user_id=?",
                        Integer.class,
                        t.parentId,
                        t.assigneeId)
                > 0,
        "执行人尚未加入本项目");
    Problem.check(
        worker.is("SUPER") || (worker.is("WORKER") && Objects.equals(worker.unitId(), t.unitId)),
        "执行人授权已变化");
    d.need("requirements", 1000);
    d.integer("accuracy", 80, 1, 300);
    d.integer("audioMin", 0, 0, 20);
    Object allowed = zone.getDetails().get("boundary");
    Object boundary = d.get("executionBoundary") == null ? allowed : d.get("executionBoundary");
    Polygon shape = Geo.polygon(boundary);
    Problem.check(Geo.polygon(allowed).covers(shape), "任务执行边界超出所选作业区或分区");
    d.put("areaBoundary", area.getDetails().get("boundary"));
    if (!Objects.equals(area.id, zone.id)) d.put("zoneBoundary", allowed);
    List<Values> points = Geo.objects(d.get("points"));
    if (t.category.equals("地面走查")) {
      Problem.check(!points.isEmpty(), "地面任务至少一个计划点");
      for (Values p : points) {
        p.need("name", 100);
        Problem.check(
            Geo.covers(shape, Geo.xy(p.number("longitude"), p.number("latitude"))), "计划点超出任务范围");
        p.integer("radius", 80, 30, 300);
        p.integer("photos", 1, 0, 20);
      }
    } else {
      Polygon survey = Geo.polygon(d.get("survey"));
      Problem.check(shape.covers(survey), "普查区域超出范围");
      Problem.check(Geo.covers(shape, Geo.xy(d.get("launch"))), "起降点超出范围");
      if (!(d.get("route") instanceof List<?> r) || r.size() < 2 || r.size() > 200)
        throw Problem.bad("巡查样线至少两个点");
      Coordinate[] path = r.stream().map(Geo::xy).toArray(Coordinate[]::new);
      Problem.check(survey.covers(Geo.GF.createLineString(path)), "计划样线超出普查范围");
    }
    int version = d.integer("planVersion", 0, 0, 10000) + 1;
    d.put("planVersion", version);
    d.put("boundary", boundary);
    d.put("areaVersion", area.version);
    d.put("zoneVersion", zone.version);
    d.put("assigneeId", t.assigneeId);
    d.put("projectId", t.parentId);
    d.put("speciesId", t.speciesId);
    d.put("category", t.category);
    d.put("areaId", t.areaId);
    d.put("objective", t.body);
    Item plan = st.row(a, "plan", t.title + " · 第 " + version + " 版", "已锁定");
    plan.parentId = t.id;
    plan.taskId = t.id;
    plan.unitId = t.unitId;
    plan.areaId = t.areaId;
    plan.details(d);
    st.create(plan);
    for (Values p : points) {
      Item point = st.row(a, "point", p.str("name"), "计划点");
      point.parentId = plan.id;
      point.taskId = t.id;
      point.areaId = t.areaId;
      point.unitId = t.unitId;
      p.put("planId", plan.id);
      p.put("planVersion", version);
      p.put("zoneId", d.id("zoneId"));
      point.details(p);
      st.create(point);
    }
    d.put("planId", plan.id);
    t.details(d);
    st.state(a, t, "待接收", "锁定版本 " + version);
    st.notify(t.assigneeId, t, "收到调查任务：" + t.title);
  }

  void transition(Actor a, Item t, String cmd, Values v) {
    Values d = t.getDetails();
    String reason = v.text("reason", 800);
    switch (cmd) {
      case "publish" -> publish(a, t);
      case "accept" -> {
        st.executor(a, t);
        st.expect(t, "待接收");
        st.state(a, t, "待开始", "");
      }
      case "reject" -> {
        st.executor(a, t);
        st.expect(t, "待接收");
        st.state(a, t, "已拒收", v.need("reason", 800));
        st.notify(t.ownerId, t, "任务被拒收：" + t.title);
      }
      case "start" -> {
        st.executor(a, t);
        st.expect(t, "待开始");
        st.state(a, t, "进行中", "");
      }
      case "reopen" -> {
        st.manager(a, t.unitId);
        requireCorrectionsComplete(t);
        st.expect(t, "待接收", "待开始", "已拒收", "需补正");
        st.state(a, t, "草稿", v.need("reason", 800));
      }
      case "cancel" -> {
        st.manager(a, t.unitId);
        st.expect(t, "草稿", "待接收", "待开始", "已拒收");
        st.state(a, t, "已取消", v.need("reason", 800));
      }
      case "submit", "approve" -> {
        boolean approve = cmd.equals("approve");
        if (approve) {
          st.manager(a, t.unitId);
          st.expect(t, "待验收");
        } else {
          st.executor(a, t);
          st.expect(t, "进行中", "需补正");
          d.put("summary", v.need("reason", 2000));
          t.details(d);
        }
        checkEvidence(t);
        st.state(a, t, approve ? "已完成" : "待验收", reason);
        st.notify(approve ? t.assigneeId : t.ownerId, t, "任务" + t.state + "：" + t.title);
        if (approve) {
          // An earlier plan's observations are historical evidence, even if the task was reopened.
          for (Item observation : st.mapper().list(a, Values.of("kind","observation","taskId",t.id,"state","已提交"),
                  Integer.MAX_VALUE, 0)) {
            if (Objects.equals(observation.getDetails().id("planId"), d.id("planId")))
              st.state(a, observation, "已通过", "当前计划验收通过");
          }
        }
      }
      case "return" -> {
        st.manager(a, t.unitId);
        st.expect(t, "待验收");
        st.state(a, t, "需补正", v.need("reason", 800));
        st.notify(t.assigneeId, t, "验收退回：" + reason);
      }
      default -> throw Problem.bad("未定义的任务操作");
    }
  }

  // 从退回按钮传来的 reason 连同该观察当时的内容写入 observation_revision。
  // 观察进入“需补正”。如果所属任务正待验收，任务也进入“需补正”。
  void returnObservation(Actor actor, Item observation, Values input) {
    Problem.check(observation.taskId != null, "请选择任务内的观察记录");
    Item task = st.locked(observation.taskId);
    st.manager(actor, task.unitId);
    st.expect(task, "进行中", "待验收", "需补正");
    st.expect(observation, "已提交");
    Values evidence = observation.getDetails();
    Problem.check(Objects.equals(evidence.id("planId"), task.getDetails().id("planId")),
        "只能退回当前计划的观察");
    String reason = input.need("reason", 800);
    Values snapshot = Values.of("title", observation.title, "body", observation.body,
        "speciesId", observation.speciesId, "pointId", observation.parentId, "state", observation.state,
        "details", evidence, "files", st.attachments(observation.id));
    st.db().update("insert into observation_revision(observation_id,version,reviewer_id,reason,snapshot) values(?,?,?,?,?)",
        observation.id, observation.version, actor.id(), reason, snapshot.json());
    evidence.put("returnReason", reason);
    observation.details(evidence);
    st.state(actor, observation, "需补正", reason);
    if (task.state.equals("待验收")) st.state(actor, task, "需补正", reason);
    st.notify(observation.ownerId, observation, "观察退回补正：" + reason);
  }

  void requireCorrectionsComplete(Item task) {
    int pending = st.db().queryForObject(
        "select count(*) from item where kind='observation' and task_id=? and state='需补正' and not deleted",
        Integer.class, task.id);
    Problem.check(pending == 0, "请先重新提交已退回的观察记录");
  }

  void checkEvidence(Item t) {
    requireCorrectionsComplete(t);
    long plan = t.getDetails().requireId("planId");
    List<Item> obs =
        st.mapper()
            .list(
                new Actor(0, "", "", "SUPER", null, ""),
                Values.of("kind", "observation", "taskId", t.id),
                10000,
                0);
    obs =
        obs.stream()
            .filter(x -> !"草稿".equals(x.state) && Objects.equals(x.getDetails().id("planId"), plan))
            .toList();
    if (t.category.equals("无人机巡查")) {
      long n =
          st.db()
              .queryForObject(
                  "select count(*) from item where kind='flight' and parent_id=? and asset_id is"
                      + " not null and not deleted",
                  Long.class,
                  plan);
      Problem.check(n > 0, "请提交本版计划的完整架次与影像");
      return;
    }
    for (Item p :
        st.mapper()
            .list(
                new Actor(0, "", "", "SUPER", null, ""),
                Values.of("kind", "point", "parentId", plan),
                150,
                0)) {
      if (p.getDetails().containsKey("required") && !p.getDetails().flag("required")) continue;
      boolean pass =
          obs.stream()
              .anyMatch(
                  o ->
                      Objects.equals(o.parentId, p.id)
                          && (o.getDetails().flag("verified")
                              || o.getDetails().flag("exceptionApproved")));
      Problem.check(pass, "必到点「" + p.title + "」缺少到达、材料或已批准的例外");
    }
    int min = t.getDetails().integer("audioMin", 0, 0, 20);
    if (min > 0) {
      Set<Long> ids = new HashSet<>();
      for (Item o : obs)
        ids.addAll(
            st.db()
                .queryForList(
                    "select f.id from asset f join attachment a on f.id=a.asset_id where"
                        + " a.item_id=? and f.mime like 'audio/%'",
                    Long.class, o.id));
      Problem.check(ids.size() >= min, "音频材料不足");
    }
  }

  Item observation(Actor a, Values v, Item old) {
    Item o = old == null ? st.row(a, "observation", v.need("title", 160), "草稿") : old;
    if (old != null) {
      st.own(a, o);
      st.expect(o, "草稿", "需补正");
    }
    boolean correction = "需补正".equals(o.state);
    Values previous = o.getDetails();
    if (old != null && old.taskId != null) {
      Problem.check(Objects.equals(old.taskId, v.id("taskId")), "不能更改观察所属任务");
      if (correction) {
        Problem.check(!v.flag("draft"), "补正记录须重新提交");
        Problem.check(old.parentId == null || Objects.equals(old.parentId, v.id("pointId")), "不能更改原计划点");
      }
    }
    o.title = v.need("title", 160);
    o.body = v.text("body", 5000);
    o.speciesId = v.id("speciesId");
    if (o.speciesId != null) st.visible(a, o.speciesId, "species");
    Values d =
        v.only(
            "date",
            "habitat",
            "quantity",
            "locationLabel",
            "tentative",
            "phenophase",
            "identifyId",
            "longitude",
            "latitude",
            "fix",
            "locationSource",
            "reason",
            "crs",
            "publicRequested");
    Problem.check(
        d.str("phenophase").isBlank()
            || Set.of("萌芽", "展叶", "开花", "结果", "变色", "落叶", "迁徙", "繁殖").contains(d.str("phenophase")),
        "未知物候阶段");
    LocalDate.parse(d.need("date", 10));
    d.integer("quantity", 1, 0, 100000);
    d.need("habitat", 250);
    if (d.id("identifyId") != null) {
      Item ident = st.visible(a, d.requireId("identifyId"), "identify");
      st.own(a, ident);
      st.expect(ident, "成功");
    }
    o.taskId = v.id("taskId");
    List<Long> files = v.ids("files");
    for (Long f : files) st.validateFile(a, f);
    if (o.taskId != null) {
      Item t = st.locked(o.taskId);
      st.executor(a, t);
      st.expect(t, "进行中", "需补正");
      o.unitId = t.unitId;
      o.areaId = t.areaId;
      Values plan = t.getDetails();
      d.put("planId", plan.requireId("planId"));
      d.put("planVersion", plan.get("planVersion"));
      d.put("zoneId", plan.get("zoneId"));
      if (t.category.equals("地面走查")) {
        Item p = st.raw(v.requireId("pointId"), "point");
        Problem.check(Objects.equals(p.parentId, plan.id("planId")), "计划点不属于当前版本");
        o.parentId = p.id;
        if (v.flag("draft") && (d.str("longitude").isBlank() || d.str("latitude").isBlank())) {
          d.put("verified", false);
          d.put("locationStatus", "待定位");
        } else {
          String src = d.need("locationSource", 20);
          Problem.check(
              Set.of("GPS", "手工", "地图", "测试模拟").contains(src) && "WGS84".equals(d.str("crs")),
              "位置来源或坐标系无效");
          Coordinate loc = Geo.xy(d.number("longitude"), d.number("latitude"));
          boolean gps = false;
          Coordinate measured = loc;
          if (d.get("fix") instanceof Map<?, ?> m) {
            Values fix = Values.parse(Values.JSON.valueToTree(m).toString());
            measured = Geo.xy(fix.number("longitude"), fix.number("latitude"));
            double accuracy = fix.number("accuracy");
            Instant at = Instant.parse(fix.need("time", 50));
            Problem.check(accuracy >= 0 && !at.isAfter(Instant.now().plusSeconds(90)), "定位时间或精度无效");
            gps =
                src.equals("GPS")
                    && fix.str("source").equals("GPS")
                    && accuracy <= plan.integer("accuracy", 80, 1, 300)
                    && at.isAfter(Instant.now().minusSeconds(900))
                    && Geo.distance(loc, measured) < 2;
          }
          Coordinate dest =
              Geo.xy(p.getDetails().number("longitude"), p.getDetails().number("latitude"));
          double dist = Geo.distance(measured, dest);
          boolean inside = Geo.covers(Geo.polygon(plan.get("boundary")), measured);
          int photos = 0;
          for (Long file : files)
            if (st.db()
                .queryForObject("select mime from asset where id=?", String.class, file)
                .startsWith("image/")) photos++;
          boolean sameFix = correction && Objects.equals(previous.get("fix"), d.get("fix"))
              && Objects.equals(previous.str("locationSource"), src)
              && !previous.str("longitude").isEmpty() && !previous.str("latitude").isEmpty()
              && previous.number("longitude") == loc.x && previous.number("latitude") == loc.y;
          if (sameFix && previous.flag("verified")) gps = true;
          if (sameFix && previous.flag("exceptionApproved") && new HashSet<>(files).equals(new HashSet<>(st.attachments(o.id))))
            d.putAll(previous.only("exceptionApproved", "exceptionReason", "exceptionActor"));
          boolean verified =
              gps
                  && inside
                  && dist <= p.getDetails().integer("radius", 80, 30, 300)
                  && photos >= p.getDetails().integer("photos", 1, 0, 20);
          d.put("distance", Math.round(dist));
          d.put("inside", inside);
          d.put("photoCount", photos);
          d.put("verified", verified);
          if (!verified && !v.flag("draft")) d.need("reason", 800);
        }
      }
    }
    o.details(d);
    if (correction) {
      st.state(a, o, "已提交", "已按退回意见补正");
      st.notify(st.raw(o.taskId, "task").ownerId, o, "观察已补正：" + o.title);
    } else {
      o.state = v.flag("draft") ? "草稿" : "已提交";
      save(o, old);
    }
    if (old != null) st.db().update("delete from attachment where item_id=?", o.id);
    st.attach(a, o, files);
    if (!v.flag("draft")) for (long f : files) st.sample(a, f, o.speciesId, o, o.title);
    return o;
  }

  Item flight(Actor a, Values v) {
    Item t = st.locked(v.requireId("taskId"));
    st.executor(a, t);
    st.expect(t, "进行中", "需补正");
    Problem.check(t.category.equals("无人机巡查"), "仅用于无人机任务");
    LocalDateTime begin = LocalDateTime.parse(v.need("start", 40)),
        end = LocalDateTime.parse(v.need("end", 40));
    Problem.check(end.isAfter(begin), "架次结束时间应晚于开始");
    List<Long> files = v.ids("files");
    Problem.check(!files.isEmpty(), "至少一份原始影像");
    for (Long f : files) {
      st.validateFile(a, f);
      Problem.check(
          st.db()
              .queryForObject("select mime from asset where id=?", String.class, f)
              .startsWith("image/"),
          "架次材料需要影像");
    }
    Item r = st.row(a, "flight", v.need("title", 120), "已记录");
    r.taskId = t.id;
    r.unitId = t.unitId;
    r.areaId = t.areaId;
    r.assetId = files.get(0);
    r.parentId = t.getDetails().requireId("planId");
    r.body = v.need("body", 2000);
    r.details(v.only("start", "end", "reason"));
    st.create(r);
    st.attach(a, r, files);
    for (long f : files) st.sample(a, f, t.speciesId, r, r.title);
    return r;
  }
}
