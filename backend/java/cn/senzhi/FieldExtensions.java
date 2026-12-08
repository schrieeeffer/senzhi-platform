package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.*;
import org.locationtech.jts.geom.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/field")
public class FieldExtensions {
  final Accounts users;
  final Store store;
  final Fieldwork field;

  FieldExtensions(Accounts users, Store store, Fieldwork field) {
    this.users = users;
    this.store = store;
    this.field = field;
  }

  /**
   * 航线编辑器提交 areaId、boundary、spacing、heading 和 optimize。核对范围后由 SurveyRoutes.design 计算，
   * 前端用 route 画航线，用 heading、meters 等展示结果。
   */
  @PostMapping("/transects")
  Values transects(@RequestBody Values v, HttpServletRequest req) {
    Actor a = users.current(req);
    a.require("SUPER", "MANAGER");
    Item region = store.visible(a, v.requireId("areaId"), "area");
    store.manager(a, region.unitId);
    Polygon parent = Geo.polygon(region.getDetails().get("boundary"));
    Polygon boundary = Geo.polygon(v.get("boundary"));
    Problem.check(parent.covers(boundary), "普查范围超出授权作业区");
    return SurveyRoutes.design(v);
  }

  /**
   * 离线采集队列每条都带 clientId、kind 和任务计划信息。observation 交 Fieldwork.observation，
   * track 在此计算轨迹并保存。按用户和 clientId 查回执，返回 id、duplicate，由队列确认同步。
   */
  @Transactional
  @PostMapping("/sync")
  public Values sync(@RequestBody Values v, HttpServletRequest req) {
    Actor a = users.current(req);
    a.require("SUPER", "WORKER", "MANAGER");
    String token = v.need("clientId", 50);
    Problem.check(token.matches("[A-Za-z0-9-]{12,50}"), "补传编号无效");
    store.db().queryForObject("select id from app_user where id=? for update", Long.class, a.id());
    String kind = v.need("kind", 20);
    Problem.check(Set.of("observation", "track").contains(kind), "未知补传类型");
    var done =
        store
            .db()
            .queryForList(
                "select item_id from field_receipt where owner_id=? and token=?",
                Long.class,
                a.id(),
                token);
    if (!done.isEmpty()) return Values.of("id", done.get(0), "duplicate", true);
    Item t = store.visible(a, v.requireId("taskId"), "task");
    store.executor(a, t);
    store.expect(t, "进行中", "需补正");
    Problem.check(Objects.equals(t.getDetails().id("planId"), v.id("planId")), "任务计划已变更，请重新核对后采集");
    Item r;
    if (kind.equals("observation")) r = field.observation(a, v, null);
    else {
      List<List<Double>> xy = new ArrayList<>();
      List<Values> fixes = new ArrayList<>();
      Problem.check("WGS84".equals(v.str("crs")), "轨迹必须使用 WGS84");
      Problem.check(v.get("points") instanceof List<?>, "轨迹缺少坐标");
      List<?> raw = (List<?>) v.get("points");
      Problem.check(raw.size() >= 2 && raw.size() <= 5000, "每段轨迹须有 2–5000 个点");
      String from = v.need("source", 30);
      Problem.check(Set.of("设备定位", "GPX", "GeoJSON", "测试模拟").contains(from), "未知轨迹来源");
      Instant last = null;
      for (Object point : raw) {
        Problem.check(point instanceof Map<?, ?>, "轨迹点格式错误");
        Values fix = Values.parse(Values.JSON.valueToTree(point).toString());
        Coordinate c = Geo.xy(fix.number("longitude"), fix.number("latitude"));
        if (!fix.str("time").isBlank()) {
          Instant time = Instant.parse(fix.str("time"));
          Problem.check(last == null || !time.isBefore(last), "轨迹时间逆序");
          last = time;
        }
        if (!fix.str("accuracy").isBlank()) Problem.check(fix.number("accuracy") >= 0, "轨迹精度无效");
        if (from.equals("设备定位"))
          Problem.check(
              !fix.str("time").isBlank()
                  && !fix.str("accuracy").isBlank()
                  && fix.str("source").equals("GPS"),
              "缺少实测时间、精度或来源");
        xy.add(List.of(c.x, c.y));
        fixes.add(fix.only("longitude", "latitude", "time", "accuracy", "source"));
      }
      Values stats = compare(t, xy);
      stats.putAll(
          Values.of(
              "route",
              xy,
              "fixes",
              fixes,
              "crs",
              "WGS84",
              "source",
              from,
              "planId",
              t.getDetails().id("planId"),
              "planVersion",
              t.getDetails().get("planVersion"),
              "plannedRoute",
              t.getDetails().get("route")));
      if (v.id("flightId") != null) {
        Item flight = store.visible(a, v.requireId("flightId"), "flight");
        Problem.check(
            Objects.equals(t.id, flight.taskId)
                && Objects.equals(flight.parentId, t.getDetails().id("planId")),
            "架次与任务或计划版本不一致");
        stats.put("flightId", flight.id);
      }
      r = store.row(a, "track", v.need("title", 130), "已记录");
      r.taskId = t.id;
      r.unitId = t.unitId;
      r.areaId = t.areaId;
      r.parentId = t.getDetails().id("planId");
      r.details(stats);
      store.create(r);
    }
    store
        .db()
        .update(
            "insert into field_receipt(owner_id,token,item_id) values(?,?,?)", a.id(), token, r.id);
    return Values.of("id", r.id, "duplicate", false);
  }

  Values compare(Item task, List<List<Double>> path) {
    var d = task.getDetails();
    Polygon area = Geo.polygon(d.get("boundary"));
    int outside = 0;
    double length = 0, worst = 0, total = 0;
    Coordinate prev = null;
    List<Coordinate> plan = new ArrayList<>();
    if (d.get("route") instanceof List<?> route) for (Object x : route) plan.add(Geo.xy(x));
    if (plan.isEmpty() && d.id("planId") != null)
      for (Item p :
          store
              .db()
              .queryForList(
                  "select id from item where parent_id=? and kind='point' and not deleted order by"
                      + " id",
                  Long.class,
                  d.id("planId"))
              .stream()
              .map(store::raw)
              .toList())
        plan.add(Geo.xy(p.getDetails().number("longitude"), p.getDetails().number("latitude")));
    for (var v : path) {
      Coordinate c = Geo.xy(v);
      if (!Geo.covers(area, c)) outside++;
      if (prev != null) length += Geo.distance(prev, c);
      prev = c;
      if (!plan.isEmpty()) {
        double near = Geo.distance(plan.get(0), c);
        for (int i = 1; i < plan.size(); i++) {
          var seg = new LineSegment(plan.get(i - 1), plan.get(i));
          near = Math.min(near, Geo.distance(c, seg.closestPoint(c)));
        }
        worst = Math.max(worst, near);
        total += near;
      }
    }
    return Values.of(
        "distanceMeters",
        Math.round(length),
        "outsidePoints",
        outside,
        "meanDeviation",
        plan.isEmpty() ? null : Math.round(total / path.size()),
        "maxDeviation",
        plan.isEmpty() ? null : Math.round(worst),
        "pointCount",
        path.size());
  }
}
