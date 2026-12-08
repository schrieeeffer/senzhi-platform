package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** 图鉴的分类树、检索、参考资料与关系。Directory 查询目录和物种资料。 */
@RestController
@RequestMapping("/api")
public class AtlasController {
  private final Accounts accounts;
  private final Store store;
  private final Directory directory;

  AtlasController(Accounts accounts, Store store, Directory directory) {
    this.accounts = accounts;
    this.store = store;
    this.directory = directory;
  }

  @GetMapping("/directory")
  Object tree(@RequestParam Map<String, String> q) {
    return directory.tree(new Values(q));
  }

  @GetMapping("/directory/{id}/path")
  Object path(@PathVariable long id) {
    return directory.path(id);
  }

  @GetMapping("/list/species")
  Object searchSpecies(@RequestParam Map<String, String> filters, HttpServletRequest request) {
    // 已停用账号的旧会话会在读取当前身份时失效，游客仍能查阅公开名录。
    accounts.current(request);
    return directory.search(new Values(filters));
  }

  @GetMapping("/species/{id}/references")
  Object references(@PathVariable long id, @RequestParam Map<String, String> q) {
    store.raw(id, "species");
    return directory.references(id, new Values(q));
  }

  @GetMapping("/relations/{id}/neighbors")
  Object neighbors(@PathVariable long id, HttpServletRequest request) {
    return DomainLinks.neighbors(store, accounts.current(request), id);
  }

  @PostMapping("/create/species")
  Object createSpecies(@RequestBody Values fields, HttpServletRequest request) {
    return directory.maintain(accounts.current(request), "species", fields, null);
  }

  @PostMapping("/create/taxon")
  Object createTaxon(@RequestBody Values fields, HttpServletRequest request) {
    return directory.maintain(accounts.current(request), "taxon", fields, null);
  }
}
