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

  @GetMapping("/item/{id}")
  Object detail(@PathVariable long id, HttpServletRequest request) {
    return details.read(accounts.current(request), id);
  }

  @PostMapping("/create/{kind}")
  Object create(@PathVariable String kind, @RequestBody Values fields, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    return workflows.create(viewer, kind, fields);
  }

  @PostMapping("/edit/{id}")
  Object edit(@PathVariable long id, @RequestBody Values fields, HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    viewer.requireLogin();
    Item old = store.visible(viewer, id);
    if (Set.of("species", "taxon").contains(old.kind))
      return directory.maintain(viewer, old.kind, fields, id);
    return workflows.edit(viewer, id, fields);
  }

  @PostMapping("/action/{id}/{cmd}")
  Object act(
      @PathVariable long id,
      @PathVariable String cmd,
      @RequestBody Values fields,
      HttpServletRequest request) {
    return workflows.act(accounts.current(request), id, cmd, fields);
  }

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
