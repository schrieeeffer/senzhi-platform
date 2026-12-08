package cn.senzhi;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.zip.ZipFile;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 索引本机实存的文件。公开档案、素材署名与训练特征保留在原表中。 */
@Component
class LocalMediaIndex implements ApplicationRunner {
  private final JdbcTemplate db;
  private final MediaService media;

  LocalMediaIndex(JdbcTemplate db, MediaService media) {
    this.db = db;
    this.media = media;
  }

  private Set<String> libraryFiles() throws IOException {
    var files = new HashSet<String>();
    for (Path directory : media.atlasDirectories()) {
      if (!Files.isDirectory(directory)) continue;
      try (var archives = Files.newDirectoryStream(directory, "[0-9][0-9].zip")) {
        for (var shard : archives) {
          String prefix = "atlas/" + shard.getFileName().toString().substring(0, 2) + "/";
          try (var zip = new ZipFile(shard.toFile())) {
            zip.stream().filter(e -> !e.isDirectory()).forEach(e -> files.add(prefix + e.getName()));
          }
        }
      }
    }
    for (Path directory : media.birdDirectories()) {
      if (!Files.isDirectory(directory)) continue;
      try (var entries = Files.list(directory)) {
        entries.filter(Files::isRegularFile).forEach(p -> files.add("bird-audio/" + p.getFileName()));
      }
    }
    return files;
  }

  @Override
  @Transactional
  public void run(ApplicationArguments args) throws IOException {
    var files = libraryFiles();
    var ids = new ArrayList<Long>();
    db.query("select id,storage from asset", (RowCallbackHandler) row -> {
      String name = row.getString("storage");
      boolean present = files.contains(name);
      if (name.startsWith("guide/")) present = new ClassPathResource("static/" + name).exists();
      else if (!name.contains("/")) present = media.attachment(name).isReadable();
      if (present) ids.add(row.getLong("id"));
    });
    db.update("delete from local_media");
    db.batchUpdate("insert into local_media(asset_id) values(?)", ids, 512,
        (statement, id) -> statement.setLong(1, id));
  }
}
