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

  /**
   * taxonomy-tree.js 用 parent 指定父节点，也可传入 q 和页码。Directory.tree 返回本层的 rows 与 total，
   * 前端据此展开分类树。
   */
  @GetMapping("/directory")
  Object tree(@RequestParam Map<String, String> q) {
    return directory.tree(new Values(q));
  }

  /**
   * 分类树用选中节点的 id 请求祖先链。Directory.path 返回沿途的节点，
   * taxonomy-tree.js 用它们展开到目标位置。
   */
  @GetMapping("/directory/{id}/path")
  Object path(@PathVariable long id) {
    return directory.path(id);
  }

  /**
   * 物种列表和物种选择框把 q、分类及分页条件交给 Directory.search。返回的 rows 生成物种卡或候选项，
   * total 供列表翻页。
   */
  @GetMapping("/list/species")
  Object searchSpecies(@RequestParam Map<String, String> filters, HttpServletRequest request) {
    // 已停用账号的旧会话会在读取当前身份时失效，游客仍能查阅公开名录。
    accounts.current(request);
    return directory.search(new Values(filters));
  }

  /**
   * 物种详情在路径中给出 id，查询串可带 q、page、size。Directory.references 查该物种的资料，
   * species-profile.js 将结果交给出处表格。
   */
  @GetMapping("/species/{id}/references")
  Object references(@PathVariable long id, @RequestParam Map<String, String> q) {
    store.raw(id, "species");
    return directory.references(id, new Values(q));
  }

  /**
   * 关系网络提交选中的关系 id。DomainLinks.neighbors 取出 entity、terms 和 species，
   * species-network.js 用它们显示实体、关联词与物种。
   */
  @GetMapping("/relations/{id}/neighbors")
  Object neighbors(@PathVariable long id, HttpServletRequest request) {
    return DomainLinks.neighbors(store, accounts.current(request), id);
  }

  /**
   * 物种表单把 title、latin、parentId、生境、形态及来源交给 Directory.maintain，以 species 类型保存。
   * record-editor.js 用返回的 id 打开详情。
   */
  @PostMapping("/create/species")
  Object createSpecies(@RequestBody Values fields, HttpServletRequest request) {
    return directory.maintain(accounts.current(request), "species", fields, null);
  }

  /**
   * 分类表单把 title、latin、rank、parentId 等字段交给 Directory.maintain，以 taxon 类型保存。
   * record-editor.js 读取返回的记录编号。
   */
  @PostMapping("/create/taxon")
  Object createTaxon(@RequestBody Values fields, HttpServletRequest request) {
    return directory.maintain(accounts.current(request), "taxon", fields, null);
  }
}
