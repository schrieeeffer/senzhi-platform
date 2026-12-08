package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** 共享记录的列表、详情和增删改。先检查当前用户的可见范围，再组装各业务详情。 */
@RestController
@RequestMapping("/api")
public class RecordController {
  private final Accounts accounts;
  private final Store store;
  private final Directory directory;
  private final Workflows workflows;
  private final RecordDetails details;

  RecordController(
      Accounts accounts,
      Store store,
      Directory directory,
      Workflows workflows,
      RecordDetails details) {
    this.accounts = accounts;
    this.store = store;
    this.directory = directory;
    this.workflows = workflows;
    this.details = details;
  }

  /**
   * 列表用 kind 选择记录类型，再传过滤条件和页码。Store.list 通过 ItemMapper 查询可见记录，
   * 普通列表读取 rows 与 total。收藏地图另取含物种的列表，作业区列表还补上任务数。
   */
  @GetMapping("/list/{kind}")
  Object list(
      @PathVariable String kind, @RequestParam Map<String, String> q, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    Values fields = new Values(q);
    if (Set.of("unit", "post", "comment").contains(kind)) viewer.require("ADMIN", "SUPER");
    if (Set.of("area", "task").contains(kind))
      viewer.require("SUPER", "ADMIN", "MANAGER", "WORKER");
    if (kind.equals("favorite") && fields.flag("mapped")) {
      viewer.requireLogin();
      return store.mapper().favoritesWithSpecies(viewer.id());
    }
    Values page = store.list(viewer, kind, fields);
    if (kind.equals("area")) {
      for (Object entry : (List<?>) page.get("rows")) {
        Item area = (Item) entry;
        Values attrs = area.getDetails();
        attrs.put(
            "taskCount",
            store.mapper().count(viewer, Values.of("kind", "task", "areaId", area.id)));
        area.details(attrs);
      }
    }
    return page;
  }

  /**
   * 各详情页把记录 id 交给 RecordDetails.read。它检查可见性，返回 row 并按类型附加媒体、计划或关联数据。
   * record-detail.js 和各业务详情读取对应字段。
   */
  @GetMapping("/item/{id}")
  Object detail(@PathVariable long id, HttpServletRequest request) {
    return details.read(accounts.current(request), id);
  }

  /**
   * 表单把类型放在 kind，把字段放在 JSON 请求体。Workflows.create 据类型分派，
   * 例如 task 交给 Fieldwork.draft，observation 交给 Fieldwork.observation。前端从返回的记录取得 id。
   */
  @PostMapping("/create/{kind}")
  Object create(@PathVariable String kind, @RequestBody Values fields, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    return workflows.create(viewer, kind, fields);
  }

  /**
   * 编辑表单在路径里给出 id。物种和分类字段交 Directory.maintain，其余类型交 Workflows.edit。
   * record-editor.js 用保存后的记录回到详情。
   */
  @PostMapping("/edit/{id}")
  Object edit(@PathVariable long id, @RequestBody Values fields, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    viewer.requireLogin();
    Item old = store.visible(viewer, id);
    if (Set.of("species", "taxon").contains(old.kind))
      return directory.maintain(viewer, old.kind, fields, id);
    return workflows.edit(viewer, id, fields);
  }

  /**
   * 按钮用 id 指定记录、cmd 指定动作，说明或附件放在 fields。Workflows.act 按记录类型分派，
   * 例如任务验收、单条观察退回和专家补充分别进入不同分支。调用页面据结果刷新记录。
   */
  @PostMapping("/action/{id}/{cmd}")
  Object act(
      @PathVariable long id,
      @PathVariable String cmd,
      @RequestBody Values fields,
      HttpServletRequest request) {
    return workflows.act(accounts.current(request), id, cmd, fields);
  }

  /**
   * 批量操作把勾选的编号放在 ids，把种类放在路径中。账号交 Accounts.authorize 停用，日志和出处做归档，
   * 一般记录交 Store.remove。ui.js 读取 success 和每个 failed 的 id、reason。
   */
  @PostMapping("/remove/{kind}")
  Object remove(@PathVariable String kind, @RequestBody Values fields, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    viewer.requireLogin();
    if (Set.of(
            "species",
            "taxon",
            "unit",
            "article",
            "relation",
            "setting",
            "reference",
            "log",
            "account")
        .contains(kind)) viewer.require("ADMIN", "SUPER");
    List<Long> ids = fields.ids("ids");
    Problem.check(!ids.isEmpty(), "请选择记录");
    List<Values> failed = new ArrayList<>();
    int done = 0;
    for (long id : ids) {
      try {
        switch (kind) {
          case "account" -> accounts.authorize(viewer, id, Values.of("active", false));
          case "log", "reference" -> {
            viewer.require("ADMIN", "SUPER");
            String q =
                kind.equals("log")
                    ? "update audit_log set archived=true where id=? and not archived"
                    : "update species_reference set archived=true where id=? and not archived";
            if (store.db().update(q, id) != 1) throw Problem.missing();
            if (kind.equals("reference")) AtlasEnrichment.afterArchive(store, id);
          }
          default -> store.remove(viewer, kind, id);
        }
        done++;
      } catch (Problem e) {
        failed.add(Values.of("id", id, "reason", e.getMessage()));
      }
    }
    store
        .audit()
        .event(
            viewer,
            "批量移出",
            kind,
            null,
            null,
            failed.isEmpty() ? "成功" : "部分失败",
            "成功 " + done + "，失败 " + failed.size() + " " + failed);
    return Values.of("success", done, "failed", failed);
  }
}
