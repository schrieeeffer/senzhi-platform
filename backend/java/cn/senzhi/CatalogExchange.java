package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.*;
import java.util.zip.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/** Exchanges public taxonomy using scientific names rather than installation-specific IDs. */
@RestController
@RequestMapping("/api")
public class CatalogExchange {
  private final Directory directory;
  private final Accounts accounts;
  private final JdbcTemplate db;

  CatalogExchange(Directory directory, Accounts accounts, JdbcTemplate db) {
    this.directory = directory;
    this.accounts = accounts;
    this.db = db;
  }

  /**
   * scripts/import_catalog.py 逐行发送分类资料。这里用 rank、latin、parentRank、parentLatin 查找本库编号，
   * 再交 Directory.maintain 保存，返回本库 id 和 created，脚本按 created 区分新增与更新。
   */
  @PostMapping("/catalog/import")
  @Transactional
  public Values importRow(HttpServletRequest req, @RequestBody Values row) {
    Actor actor = accounts.current(req);
    actor.require("ADMIN", "SUPER");
    String category = row.need("category", 20);
    String rank = row.need("rank", 10);
    Problem.check(Set.of("动物", "植物").contains(category), "category 需为动物或植物");
    String latin = row.need("latin", 190);
    db.queryForObject("select name from app_setting where name='catalogImport' for update", String.class);
    if (rank.equals("界")) {
      Problem.check(row.str("parentLatin").isBlank(), "界节点不应填写上级");
      row.remove("parentId");
    } else {
      List<Long> parents = matches(category, row.need("parentRank", 10), row.need("parentLatin", 190));
      Problem.check(parents.size() == 1, "请先导入唯一的上级分类");
      row.put("parentId", parents.get(0));
    }
    List<Long> matches = matches(category, rank, latin);
    Problem.check(matches.size() <= 1, "学名存在多条匹配记录");
    Item saved = directory.maintain(actor, rank.equals("种") ? "species" : "taxon", row,
        matches.isEmpty() ? null : matches.get(0));
    return Values.of("id", saved.id, "created", matches.isEmpty());
  }

  private List<Long> matches(String group, String rank, String latin) {
    return db.queryForList(
        "select d.id from directory_entry d join item i on i.id=d.id where not i.deleted"
        + " and d.group_name=? and d.tax_rank=? and lower(d.latin)=lower(?)", Long.class, group, rank, latin);
  }

  /**
   * 图鉴下载按钮直接请求此处。公开分类先写入 catalog.jsonl，再由 CatalogTables.write 加入配套数据。
   * 浏览器或安卓下载器把整个响应保存为 .zip。
   */
  @GetMapping("/catalog.zip")
  public ResponseEntity<StreamingResponseBody> download() {
    StreamingResponseBody body = stream -> {
      try (var zip = new ZipOutputStream(new java.io.BufferedOutputStream(stream, 65536), StandardCharsets.UTF_8)) {
        zip.setLevel(Deflater.BEST_SPEED);
        zip.putNextEntry(new ZipEntry("catalog.jsonl"));
        db.query("""
            select d.group_name,d.tax_rank,d.latin,i.title,i.body,i.attrs,
                   p.latin parent_latin,p.tax_rank parent_rank
              from directory_entry d join item i on i.id=d.id
              left join directory_entry p on p.id=i.parent_id
             where i.public_view and not i.deleted
             order by length(d.lineage),d.id
            """, (RowCallbackHandler) rs -> {
          Values attrs = Values.parse(rs.getString("attrs"));
          Values row = Values.of("category", rs.getString("group_name"), "rank", rs.getString("tax_rank"),
              "latin", rs.getString("latin"), "title", rs.getString("title"), "body", rs.getString("body"),
              "source", attrs.str("source"), "habitat", attrs.str("habitat"), "traits", attrs.str("traits"),
              "parentLatin", rs.getString("parent_latin"), "parentRank", rs.getString("parent_rank"));
          try {
            zip.write(row.json().getBytes(StandardCharsets.UTF_8));
            zip.write('\n');
          } catch (IOException e) {
            throw new SQLException("无法写入图鉴目录", e);
          }
        });
        zip.closeEntry();
        db.execute((org.springframework.jdbc.core.ConnectionCallback<Void>) connection -> {
          try {
            CatalogTables.write(connection, zip);
          } catch (IOException error) {
            throw new SQLException("无法写入图鉴资料表", error);
          }
          return null;
        });
      }
    };
    return ResponseEntity.ok().header("Content-Disposition", "attachment; filename=senzhi-species.zip")
        .contentType(MediaType.parseMediaType("application/zip")).body(body);
  }
}
