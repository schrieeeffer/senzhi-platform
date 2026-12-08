package cn.senzhi;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import javax.imageio.*;
import javax.imageio.stream.ImageInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.*;
import org.springframework.http.*;
import org.springframework.jdbc.support.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class MediaService {
  final Store st;
  final Path dir;
  final Path atlasDirectory;
  final Path birdDirectory;

  MediaService(
      Store st,
      @Value("${senzhi.data}") String dir,
      @Value("${senzhi.atlas-images:database/atlas-images}") String atlasDirectory,
      @Value("${senzhi.bird-audio:database/bird-audio}") String birdDirectory) {
    this.atlasDirectory = Path.of(atlasDirectory).toAbsolutePath().normalize();
    this.birdDirectory = Path.of(birdDirectory, "media").toAbsolutePath().normalize();
    this.st = st;
    this.dir = Path.of(dir, "uploads").toAbsolutePath().normalize();
  }

  Path uploadDirectory() { return dir; }
  Path atlasDirectory() { return atlasDirectory; }
  Path birdDirectory() { return birdDirectory; }

  String type(byte[] b) {
    if (b.length < 12) throw Problem.bad("文件内容不完整");
    if (b[0] == (byte) 0xff && b[1] == (byte) 0xd8 && b[2] == (byte) 0xff) return "image/jpeg";
    if (Arrays.equals(Arrays.copyOf(b, 8), new byte[] {(byte) 137, 80, 78, 71, 13, 10, 26, 10}))
      return "image/png";
    String h = new String(b, 0, 12, java.nio.charset.StandardCharsets.ISO_8859_1);
    if (h.startsWith("RIFF") && h.endsWith("WAVE")) return "audio/wav";
    if (h.startsWith("ID3") || (b[0] == (byte) 255 && (b[1] & 0xe0) == 0xe0)) return "audio/mpeg";
    throw Problem.bad("支持 JPEG、PNG、WAV 和 MP3 文件");
  }

  @Transactional
  @Tracked
  public Values upload(Actor a, MultipartFile file) throws IOException {
    a.requireLogin();
    Problem.check(!file.isEmpty() && file.getSize() <= 12L * 1024 * 1024, "文件应为 1 字节到 12 MiB");
    byte[] bytes = file.getBytes(), original = bytes;
    String mime = type(bytes);
    String digest;
    try {
      digest =
          java.util.HexFormat.of()
              .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (java.security.GeneralSecurityException impossible) {
      throw new IllegalStateException(impossible);
    }
    st.db().queryForObject("select id from app_user where id=? for update", Long.class, a.id());
    var known =
        st.db()
            .queryForList(
                "select id,filename,mime,bytes from asset where owner_id=? and digest=?",
                a.id(),
                digest);
    if (!known.isEmpty()) return new Values(known.get(0));
    if (mime.startsWith("image")) {
      try (ImageInputStream input =
          ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
        Iterator<ImageReader> it = ImageIO.getImageReaders(input);
        Problem.check(it.hasNext(), "图像无法解码");
        ImageReader r = it.next();
        try {
          r.setInput(input, true, true);
          Problem.check((long) r.getWidth(0) * r.getHeight(0) <= 24_000_000, "图像像素数超过 2400 万");
          BufferedImage img = r.read(0);
          ByteArrayOutputStream o = new ByteArrayOutputStream();
          ImageIO.write(img, mime.endsWith("png") ? "png" : "jpeg", o);
          Problem.check(o.size() > 0, "图像编码无效");
          bytes = o.toByteArray();
        } finally {
          r.dispose();
        }
      } catch (IOException e) {
        throw Problem.bad("图像文件损坏");
      }
    } else if (mime.endsWith("wav")) {
      try {
        javax.sound.sampled.AudioSystem.getAudioFileFormat(
            new BufferedInputStream(new ByteArrayInputStream(bytes)));
      } catch (Exception e) {
        throw Problem.bad("WAV 音频无法解码");
      }
    }
    String filename =
        Objects.toString(file.getOriginalFilename(), "样本").replaceAll("[\\\\/\\p{Cntrl}]", "_");
    filename = filename.substring(0, Math.min(filename.length(), 200));
    String key = UUID.randomUUID().toString();
    Files.createDirectories(dir);
    Path path = dir.resolve(key);
    Files.write(path, bytes, StandardOpenOption.CREATE_NEW);
    Path rawPath = dir.resolve(key + ".original");
    if (mime.startsWith("image/")) Files.write(rawPath, original, StandardOpenOption.CREATE_NEW);
    org.springframework.transaction.support.TransactionSynchronizationManager
        .registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
              public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED)
                  try {
                    Files.deleteIfExists(path);
                    Files.deleteIfExists(rawPath);
                  } catch (IOException ignored) {
                  }
              }
            });
    long id = asset(a.id(), filename, mime, key, original.length, "用户上传", "");
    st.db()
        .update(
            "update asset set digest=?,original_storage=? where id=?",
            digest,
            mime.startsWith("image/") ? key + ".original" : key,
            id);
    // 上传回包中的 id 用于以后访问文件或关联业务记录。filename、mime 和 bytes 分别标明文件名、类型和原件字节数。
    return Values.of("id", id, "filename", filename, "mime", mime, "bytes", original.length);
  }

  long asset(
      long uid, String name, String mime, String path, long length, String credit, String url) {
    KeyHolder k = new GeneratedKeyHolder();
    st.db()
        .update(
            c -> {
              PreparedStatement p =
                  c.prepareStatement(
                      "insert into asset(owner_id,filename,mime,storage,bytes,credit,source_url)"
                          + " values(?,?,?,?,?,?,?)",
                      new String[] {"id"});
              p.setLong(1, uid);
              p.setString(2, name);
              p.setString(3, mime);
              p.setString(4, path);
              p.setLong(5, length);
              p.setString(6, credit);
              p.setString(7, url);
              return p;
            },
            k);
    long id = k.getKey().longValue();
    st.db().update("insert into local_media(asset_id) values(?)", id);
    return id;
  }

  boolean available(long id) {
    return Boolean.TRUE.equals(st.db().queryForObject("select exists(select 1 from local_media where asset_id=?)", Boolean.class, id));
  }

  Map<String, Object> metadata(Actor a, long id) {
    var list = st.db().queryForList("select * from asset where id=?", id);
    if (list.isEmpty()) throw Problem.missing();
    var m = list.get(0);
    if (a.is("SUPER")
        || Objects.equals(m.get("owner_id"), a.id())
        || library(m.get("storage").toString()) && !m.get("storage").toString().startsWith("bird-audio/")) return m;
    var refs =
        st.db()
            .queryForList(
                "select id from item where asset_id=? and not deleted union select item_id from"
                    + " attachment where asset_id=?",
                Long.class,
                id,
                id);
    for (long rid : refs) if (st.mapper().count(a, Values.of("id", rid)) > 0) return m;
    throw Problem.forbidden();
  }

  boolean canReadOriginal(Actor a, long id, Map<String, Object> metadata) {
    if (!a.signedIn()) return false;
    if (library(metadata.get("storage").toString()) || a.is("SUPER")
        || Objects.equals(metadata.get("owner_id"), a.id())) return true;
    if (!a.is("MANAGER", "WORKER")) return false;
    return st.db().queryForObject(
        "select count(*) from attachment att join item obj on obj.id=att.item_id"
            + " join item task on task.id=obj.task_id where att.asset_id=? and not obj.deleted"
            + " and not task.deleted and task.unit_id=? and (?='MANAGER' or task.assignee_id=?)",
        Long.class, id, a.unitId(), a.role(), a.id()) > 0;
  }

  ResponseEntity<Resource> original(Actor a, long id) {
    a.requireLogin();
    var m = metadata(a, id);
    if (!canReadOriginal(a, id, m)) throw Problem.forbidden();
    if (library(m.get("storage").toString())) return open(a, id);
    String storage = Objects.toString(m.get("original_storage"), (String) m.get("storage"));
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .contentType(MediaType.parseMediaType((String) m.get("mime")))
        .body(new FileSystemResource(dir.resolve(storage)));
  }

  private boolean library(String storage) {
    return storage.startsWith("guide/") || storage.startsWith("atlas/") || storage.startsWith("bird-audio/");
  }

  private Resource birdAudio(String path) {
    if (!path.matches("bird-audio/(XC|IN|WM|GB)[0-9]+[.](mp3|wav|m4a|flac|ogg|aac)")) throw Problem.missing();
    return new FileSystemResource(birdDirectory.resolve(path.substring("bird-audio/".length())));
  }

  private Resource atlasPhoto(String path) {
    if (!path.matches("atlas/[0-9]{2}/[0-9]+[.]jpg")) throw Problem.missing();
    var parts = path.split("/");
    try (var archive =
        new java.util.zip.ZipFile(atlasDirectory.resolve(parts[1] + ".zip").toFile())) {
      var entry = archive.getEntry(parts[2]);
      if (entry == null) throw Problem.missing();
      try (var input = archive.getInputStream(entry)) {
        return new ByteArrayResource(input.readAllBytes());
      }
    } catch (IOException e) {
      throw Problem.missing();
    }
  }

  ResponseEntity<Resource> open(Actor a, long id) {
    var m = metadata(a, id);
    String path = (String) m.get("storage");
    Resource resource =
        path.startsWith("guide/")
            ? new ClassPathResource("static/" + path)
            : path.startsWith("atlas/")
                ? atlasPhoto(path)
                : path.startsWith("bird-audio/") ? birdAudio(path)
                : new FileSystemResource(dir.resolve(path));
    if (!resource.exists()) throw Problem.missing();
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType((String) m.get("mime")))
        .cacheControl(
            library(path)
                ? CacheControl.maxAge(java.time.Duration.ofDays(7)).cachePublic()
                : CacheControl.noStore())
        .body(resource);
  }
}
