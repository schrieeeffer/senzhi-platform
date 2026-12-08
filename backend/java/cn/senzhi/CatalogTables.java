package cn.senzhi;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.*;
import java.util.zip.*;

/** Export only public taxonomy and source records from the current local database. */
final class CatalogTables {
  private static BufferedWriter entry(ZipOutputStream zip, String file) throws IOException {
    zip.putNextEntry(new ZipEntry(file));
    var out = new BufferedWriter(new OutputStreamWriter(zip, StandardCharsets.UTF_8));
    out.write('\ufeff');
    return out;
  }

  private static void row(Writer out, Object... columns) throws IOException {
    for (int i = 0; i < columns.length; i++) {
      if (i > 0) out.write(',');
      String value = Objects.toString(columns[i], "");
      if (!value.isEmpty() && "=+@-\t\r".indexOf(value.charAt(0)) >= 0) value = "'" + value;
      out.write('"');
      out.write(value.replace("\"", "\"\""));
      out.write('"');
    }
    out.write("\r\n");
  }

  private static long species(Connection db, ZipOutputStream zip) throws SQLException, IOException {
    var labels = new HashMap<Long, String[]>();
    try (var s =
            db.prepareStatement(
                "select d.id,d.tax_rank,d.label from directory_entry d join item i on i.id=d.id"
                    + " where i.public_view and not i.deleted and d.tax_rank<>'种'");
        var r = s.executeQuery()) {
      while (r.next()) labels.put(r.getLong(1), new String[] {r.getString(2), r.getString(3)});
    }
    var out = entry(zip, "物种和分类路径.csv");
    row(
        out, "物种ID", "类别", "显示名", "学名", "命名人", "界", "门", "纲", "目", "科", "属", "种", "异名", "名录原始标识",
        "本地资料条数", "来源中文别名", "本地中文介绍", "本地生境", "本地形态", "本地封面", "编辑简介", "编辑扩展字段");
    String sql =
        "select d.*,lm.asset_id,i.body,i.attrs,coalesce(a.amount,0) amount from directory_entry d"
            + " join item i on d.id=i.id left join local_media lm on lm.asset_id=i.asset_id left join (select species_id,count(*) amount from"
            + " species_reference where not archived group by species_id) a on a.species_id=d.id"
            + " where d.tax_rank='种' and i.public_view and not i.deleted order by d.id";
    long n = 0;
    try (var s = db.prepareStatement(sql);
        var r = s.executeQuery()) {
      while (r.next()) {
        var ranks = new HashMap<String, String>();
        for (String part : r.getString("lineage").split("/"))
          if (!part.isEmpty()) {
            var parent = labels.get(Long.parseLong(part));
            if (parent != null) ranks.put(parent[0], parent[1]);
          }
        String label = r.getString("label");
        row(
            out,
            r.getLong("id"),
            r.getString("group_name"),
            label,
            r.getString("latin"),
            r.getString("authority"),
            ranks.get("界"),
            ranks.get("门"),
            ranks.get("纲"),
            ranks.get("目"),
            ranks.get("科"),
            ranks.get("属"),
            label,
            r.getString("synonyms"),
            r.getString("external_key"),
            r.getLong("amount"),
            r.getString("alternate_names"),
            r.getBoolean("has_intro"),
            r.getBoolean("has_habitat"),
            r.getBoolean("has_morphology"),
            r.getObject("asset_id") != null,
            r.getString("body"),
            r.getString("attrs"));
        n++;
      }
    }
    out.flush();
    zip.closeEntry();
    return n;
  }

  private static long references(Connection db, ZipOutputStream zip)
      throws SQLException, IOException {
    var out = entry(zip, "按物种关联的资料.csv");
    row(
        out,
        "物种ID",
        "资料ID",
        "资料类别",
        "标题",
        "原始网址",
        "署名和来源",
        "许可",
        "本地资料或摘录",
        "生境",
        "形态特征",
        "数据版本和适用范围",
        "来源学名",
        "资料集",
        "文献编号",
        "来源中文名",
        "本地简体转写");
    long n = 0;
    try (var s =
            db.prepareStatement(
                "select"
                    + " r.species_id,r.id,r.resource_type,r.name,r.url,r.attribution,r.license,r.summary,r.habitat,r.morphology,r.basis,r.matched_name,r.profile_code,r.citations,r.vernacular,r.simplified_display"
                    + " from species_reference r join item i on i.id=r.species_id where i.public_view and not"
                    + " i.deleted and not r.archived order by r.species_id,r.id");
        var r = s.executeQuery()) {
      while (r.next()) {
        Object[] cols = new Object[16];
        for (int i = 1; i <= cols.length; i++) cols[i - 1] = r.getString(i);
        row(out, cols);
        n++;
      }
    }
    out.flush();
    zip.closeEntry();
    return n;
  }

  private static long sources(
      Connection db, ZipOutputStream zip, String name, String[] headers, String query)
      throws SQLException, IOException {
    var out = entry(zip, name);
    row(out, (Object[]) headers);
    long count = 0;
    try (var s = db.prepareStatement(query);
        var r = s.executeQuery()) {
      while (r.next()) {
        Object[] cols = new Object[headers.length];
        for (int i = 0; i < cols.length; i++) cols[i] = r.getString(i + 1);
        row(out, cols);
        count++;
      }
    }
    out.flush();
    zip.closeEntry();
    return count;
  }

  static void write(Connection db, ZipOutputStream zip) throws SQLException, IOException {
    long taxa = species(db, zip), refs = references(db, zip);
    long photos =
        sources(
            db,
            zip,
            "本地照片索引.csv",
            new String[] {
              "物种ID",
              "照片名",
              "项目内介质位置",
              "字节数",
              "著作权和许可",
              "作品出处",
              "作者声明的许可代码",
              "SHA-256",
              "宽",
              "高"
            },
            """
select s.species_id,f.filename,case when f.storage like 'guide/%' then 'assets/images/species-photos/'||substring(f.storage,7)
  else 'assets/images/atlas-archives/'||substring(f.storage,7,2)||'.zip!'||substring(f.storage,10) end,
  f.bytes,f.credit,f.source_url,a.license,a.sha256,a.width,a.height
from item s join asset f on f.id=s.asset_id join local_media lm on lm.asset_id=f.id join item sp on sp.id=s.species_id and sp.public_view and not sp.deleted left join atlas_image a on a.storage=f.storage
where s.kind='sample' and not s.deleted and s.public_view and f.mime like 'image/%'
  and (f.storage like 'guide/%' or f.storage like 'atlas/%') order by s.species_id,f.id
""");
    sources(
        db,
        zip,
        "原始参考文献.csv",
        new String[] {"文献编号", "原始文献"},
        "select id,citation from atlas_bibliography order by id");
    sources(
        db,
        zip,
        "上级分类节点.csv",
        new String[] {"分类ID", "父节点ID", "等级", "名称", "学名", "下级物种总数", "来源", "中文名称来源"},
        "select"
            + " d.id,i.parent_id,d.tax_rank,d.label,d.latin,d.child_count,coalesce(d.taxon_url,'https://doi.org/10.15468/ae6ush'),d.label_source"
            + " from directory_entry d join item i on i.id=d.id where d.tax_rank<>'种' and i.public_view and not"
            + " i.deleted order by d.id");
    zip.putNextEntry(new ZipEntry("阅读说明.txt"));
    String notes =
        "森知物种数据快照\r\n\r\n物种 "
            + taxa
            + " 个，关联资料 "
            + refs
            + " 条，本地照片 "
            + photos
            + " 张。物种、资料、分类与照片按项目 ID 关联；原始文献按文献编号关联。CSV 使用 UTF-8 BOM。\r\n"
            + "分类主干：中国生物物种名录 2023，https://doi.org/10.15468/ae6ush ，CC BY-NC 4.0。\r\n"
            + "简体摘录保留原始版本链接。分类节点的中文名称出处见独立来源列。\r\n"
            + "中文维基百科内容按 CC BY-SA 4.0，原文作者及版本见各来源链接。iNaturalist"
            + " 照片保留署名和许可，索引可定位项目内的实际文件。资料表逐条列出版本、适用地区、原始署名和许可。\r\n";
    zip.write(notes.getBytes(StandardCharsets.UTF_8));
    zip.closeEntry();
  }
}
