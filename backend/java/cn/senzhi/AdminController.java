package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** 概览、账号授权和日志。列表查询在此校验访问身份和管理范围。 */
@RestController
@RequestMapping("/api")
public class AdminController {
  private final Accounts accounts;
  private final Store store;
  private final Reports reports;

  AdminController(Accounts accounts, Store store, Reports reports) {
    this.accounts = accounts;
    this.store = store;
    this.reports = reports;
  }

  /**
   * 概览页把单位、作业区、分组和日期范围交给 Reports.overview。
   * 返回的汇总数据供 overview.js 绘制统计卡片和图表。
   */
  @GetMapping("/overview")
  Object overview(HttpServletRequest request, @RequestParam Map<String, String> q) {
    return reports.overview(accounts.current(request), new Values(q));
  }

  /**
   * 从概览打开样本明细时，Reports.overviewSamples 沿用筛选条件并按页查询。
   * overview-samples.js 用 rows 绘制当前页，用 total 计算页数。
   */
  @GetMapping("/overview/samples")
  Object overviewSamples(HttpServletRequest request, @RequestParam Map<String, String> q) {
    return reports.overviewSamples(accounts.current(request), new Values(q));
  }

  /**
   * 授权页在路径中指定账号 id，在请求体中提交角色、单位或启用状态及原值。
   * Accounts.authorize 核对操作者权限并保存。account-audit.js 收到 ok 后刷新账号。
   */
  @PostMapping("/account/{id}")
  Object account(@PathVariable long id, @RequestBody Values fields, HttpServletRequest request) {
    accounts.authorize(accounts.current(request), id, fields);
    return Map.of("ok", true);
  }

  /**
   * 账号列表把搜索、单位等筛选条件交给 systemList 的 account 分支。返回 rows、total、page、size，
   * 供授权下拉框或管理列表使用。
   */
  @GetMapping({"/list/account", "/list/user"})
  Object accountList(@RequestParam Map<String, String> filters, HttpServletRequest request) {
    return systemList(accounts.current(request), "account", new Values(filters));
  }

  /**
   * 审计页把关键字、日期和账号筛选条件交给 systemList 的 log 分支。它查询 audit_log，
   * 分页结果交回日志表格。
   */
  @GetMapping("/list/log")
  Object logList(@RequestParam Map<String, String> filters, HttpServletRequest request) {
    return systemList(accounts.current(request), "log", new Values(filters));
  }

  Values systemList(Actor viewer, String kind, Values fields) {
    boolean log = kind.equals("log");
    if (log) viewer.require("SUPER", "ADMIN");
    else viewer.require("SUPER", "ADMIN", "MANAGER");
    List<Object> p = new ArrayList<>();
    String where =
        log
            ? " from audit_log l left join app_user u on l.actor_id=u.id left join item target on"
                + " target.id=l.object_id and (target.kind=l.object_type or l.object_type='接口')"
                + " where l.archived=?"
            : " from app_user u where 1=1";
    if (log) {
      p.add(fields.flag("archived"));
      if (fields.flag("businessOnly"))
        where +=
            " and l.action_name<>'登录' and (l.object_type<>'接口' or l.object_id is not null or"
                + " l.next_state='拒绝')";
    }
    if (!log && viewer.is("MANAGER")) {
      where += " and (u.unit_id=? or (u.unit_id is null and u.role='USER'))";
      p.add(viewer.unitId());
    }
    if (!log && fields.id("id") != null) {
      where += " and u.id=?";
      p.add(fields.requireId("id"));
    }
    if (log && fields.id("actorId") != null) {
      where += " and l.actor_id=?";
      p.add(fields.requireId("actorId"));
    }
    if (log && fields.id("targetAccountId") != null) {
      where += " and l.object_type='账号' and l.action_name='调整账号授权' and l.object_id=?";
      p.add(fields.requireId("targetAccountId"));
    }
    if (!fields.str("q").isEmpty()) {
      where +=
          log
              ? " and (l.action_name like ? or u.name like ? or l.object_type like ? or u.login"
                  + " like ? or l.note like ? or target.title like ? or cast(l.object_id as"
                  + " varchar) like ?)"
              : " and (u.login like ? or u.name like ? or u.role like ?)";
      String q = "%" + fields.text("q", 100) + "%";
      p.addAll(List.of(q, q, q));
      if (log) p.addAll(List.of(q, q, q, q));
    }
    if (log) {
      Values f = store.filters(fields);
      if (f.containsKey("since")) {
        where += " and l.created_at>=cast(? as date)";
        p.add(f.get("since"));
      }
      if (f.containsKey("until")) {
        where += " and l.created_at<dateadd(day,1,cast(? as date))";
        p.add(f.get("until"));
      }
    }
    if (!log && !fields.str("role").isBlank()) {
      where += " and u.role=?";
      p.add(fields.str("role"));
    }
    long total = store.db().queryForObject("select count(*)" + where, Long.class, p.toArray());
    int size = fields.integer("size", 10, 1, 100),
        page =
            Math.min(
                fields.integer("page", 1, 1, 1000000),
                Math.max(1, (int) ((total + size - 1) / size)));
    p.add(size);
    p.add((page - 1) * size);
    String cols =
        log
            ? "l.*,u.name actor,u.login actor_login,target.title object_title,target.kind"
                + " business_kind"
            : "u.id,u.name,u.name title,u.login,u.role,u.active,u.unit_id,(select"
                + " max(application_id) from expert_profile e where e.user_id=u.id)"
                + " certification_id,(select certification_status from expert_profile e where"
                + " e.user_id=u.id order by e.application_id desc nulls last limit 1)"
                + " certification_status";
    var rows =
        store
            .db()
            .queryForList(
                "select "
                    + cols
                    + where
                    + " order by "
                    + (log ? "l.id" : "u.id")
                    + " desc limit ? offset ?",
                p.toArray());
    Values result = Values.of("rows", rows, "total", total, "page", page, "size", size);
    if (log) return result;

    long superCount =
        store
            .db()
            .queryForObject(
                "select count(*) from app_user where active and role='SUPER'", Long.class);
    for (var user : rows) {
      String userRole = (String) user.get("role");
      boolean active = Boolean.TRUE.equals(user.get("active"));
      boolean editable =
          accounts.canManageTarget(viewer, userRole, (Long) user.get("unit_id"), active);
      boolean protectedSuper = active && userRole.equals("SUPER") && superCount == 1;
      user.put("canAuthorize", editable);
      user.put("canDeactivate", editable && active && viewer.admin() && !protectedSuper);
      user.put("protectedSuper", protectedSuper);
    }
    return result;
  }
}
