package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** 首页、表单可选项和工作台未读数。 */
@RestController
@RequestMapping("/api")
public class WorkspaceController {
  private final Accounts accounts;
  private final Store store;
  private final Reports reports;

  WorkspaceController(Accounts accounts, Store store, Reports reports) {
    this.accounts = accounts;
    this.store = store;
    this.reports = reports;
  }

  @GetMapping("/home")
  Object home() {
    return reports.home();
  }

  @GetMapping("/choices")
  Object choices(HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    viewer.requireLogin();
    List<?> experts =
        store
            .db()
            .queryForList(
                "select id,name from app_user where active and role='EXPERT' order by id");
    List<?> workers =
        viewer.is("SUPER")
            ? store
                .db()
                .queryForList("select id,name,unit_id from app_user where active and role='WORKER'")
            : store
                .db()
                .queryForList(
                    "select id,name,unit_id from app_user where active and role='WORKER' and"
                        + " unit_id=?",
                    viewer.unitId());
    return Values.of(
        "experts",
        experts,
        "projectLeaders",
        viewer.is("SUPER")
            ? store
                .db()
                .queryForList(
                    "select id,name,unit_id from app_user where active and role in"
                        + " ('MANAGER','WORKER') order by unit_id,role,id")
            : viewer.is("MANAGER")
                ? store
                    .db()
                    .queryForList(
                        "select id,name,unit_id from app_user where active and role in"
                            + " ('MANAGER','WORKER') and unit_id=? order by role,id",
                        viewer.unitId())
                : List.of(),
        "workers",
        workers,
        "units",
        store.all(viewer, "unit"),
        "areas",
        store.all(viewer, "area"),
        "zones",
        store.all(viewer, "zone"),
        "projects",
        store.all(viewer, "project"),
        "featured",
        store
            .db()
            .queryForList(
                "select i.id,i.title,i.category from item i join asset f on f.id=i.asset_id join"
                    + " local_media lm on lm.asset_id=f.id where i.kind='species' and i.public_view"
                    + " and not i.deleted order by title"),
        "examples",
        store
            .db()
            .queryForList(
                "select i.id,i.asset_id,i.title,i.category,s.id species_id,s.title"
                    + " species_name,s.category"
                    + " species_group,f.filename,f.mime,f.bytes,f.credit,f.source_url from item i"
                    + " left join item s on s.id=i.species_id and s.public_view and not s.deleted"
                    + " join asset f on i.asset_id=f.id join local_media lm on lm.asset_id=f.id"
                    + " where i.kind='sample' and i.public_view and not i.deleted order by"
                    + " i.category,i.id"));
  }

  @GetMapping("/notices/unread")
  Object unreadNotices(HttpServletRequest request) {
    Actor viewer = accounts.current(request);
    viewer.requireLogin();
    return Map.of("count", store.unreadNotices(viewer));
  }
}
