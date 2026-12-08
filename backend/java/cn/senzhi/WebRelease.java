package cn.senzhi;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.ServletContext;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.ResourcePatternResolver;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 网页入口使用固定地址。一次打开页面所需的全部前端文件共用同一个版本地址。 */
@RestController
public class WebRelease {
  private static final Set<String> PAGES = Set.of("index.html", "login.html", "register.html", "reset.html");
  private final Map<String, byte[]> files = new TreeMap<>();
  private final String base;
  private final String worker;

  public WebRelease(ResourcePatternResolver resolver, ObjectMapper json, ServletContext context)
      throws IOException, NoSuchAlgorithmException {
    for (String suffix : new String[]{"js", "css", "html"}) {
      for (Resource file : resolver.getResources("classpath:/static/**/*." + suffix)) {
        String url = file.getURL().toExternalForm();
        String path = url.substring(url.lastIndexOf("/static/") + "/static/".length());
        if (!path.startsWith("guide/")) files.put(path, file.getContentAsByteArray());
      }
    }
    MessageDigest hash = MessageDigest.getInstance("SHA-256");
    for (var entry : files.entrySet()) {
      hash.update(entry.getKey().getBytes(StandardCharsets.UTF_8));
      hash.update((byte) 0);
      hash.update(MessageDigest.getInstance("SHA-256").digest(entry.getValue()));
    }
    String version = HexFormat.of().formatHex(hash.digest());
    base = "/ui/" + version + "/";
    String template = new String(files.remove("sw.js"), StandardCharsets.UTF_8);
    worker = template.replace("__UI_RELEASE__", version)
        .replace("/* UI_FILES */ []", json.writeValueAsString(files.keySet()));
    for (String name : PAGES) {
      String html = new String(files.get(name), StandardCharsets.UTF_8)
          // 本地预览直接读取照片文件。通过 Tomcat 访问同一份 HTML 时使用公开的图片地址。
          .replace("src=\"../assets/images/species-photos/", "src=\"/guide/")
          .replace("src=\"./start.js\"", "src=\"" + base + "start.js\"")
          .replace("href=\"./css/main.css\"", "href=\"" + base + "css/main.css\"");
      files.put(name, html.getBytes(StandardCharsets.UTF_8));
    }
    context.setAttribute("uiBase", base);
  }

  /**
   * 浏览器直接打开首页或账号页时读取对应 HTML。HTML 中已带有 WebRelease 准备好的版本化静态资源地址，
   * 浏览器再加载该版本的样式和脚本。
   */
  @GetMapping({"/", "/index.html", "/login.html", "/register.html", "/reset.html"})
  ResponseEntity<byte[]> page(HttpServletRequest request) {
    String path = request.getServletPath();
    String name = path.length() <= 1 ? "index.html" : path.substring(1);
    return ResponseEntity.ok().cacheControl(CacheControl.noStore())
        .contentType(MediaType.TEXT_HTML).body(files.get(name));
  }

  /** start.js 读取这里返回的版本化资源的地址前缀，用于判断已打开的页面是否需要重新加载。 */
  @GetMapping(value = "/ui/version", produces = "text/plain")
  ResponseEntity<String> current() {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(base);
  }

  /** 浏览器注册 /sw.js 时从这里取得当前版本的 Service Worker 脚本，由浏览器安装后接管静态资源缓存。 */
  @GetMapping(value = "/sw.js", produces = "text/javascript;charset=UTF-8")
  ResponseEntity<String> worker() {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(worker);
  }

  /**
   * 版本化地址把版本号及资源路径交给这里查找文件。
   * 浏览器收到相应的 HTML 模板、JavaScript、样式或其他静态文件。
   */
  @GetMapping("/ui/{version}/{*path}")
  ResponseEntity<byte[]> asset(@PathVariable String version, @PathVariable String path) {
    byte[] bytes = base.equals("/ui/" + version + "/") && path.length() > 1
        ? files.get(path.substring(1)) : null;
    if (bytes == null) return ResponseEntity.notFound().build();
    String type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html";
    return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofDays(365)).immutable())
        .contentType(MediaType.parseMediaType(type + ";charset=UTF-8")).body(bytes);
  }
}
