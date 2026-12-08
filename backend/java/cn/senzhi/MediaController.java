package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** 上传、预览和下载。媒体访问权限由 MediaService 校验。 */
@RestController
@RequestMapping("/api")
public class MediaController {
  private final Accounts accounts;
  private final MediaService media;

  MediaController(Accounts accounts, MediaService media) {
    this.accounts = accounts;
    this.media = media;
  }

  @PostMapping("/upload")
  Object upload(@RequestParam("file") MultipartFile f, HttpServletRequest request)
      throws IOException {
    return media.upload(accounts.current(request), f);
  }

  @GetMapping("/file/{id}/original")
  ResponseEntity<Resource> original(@PathVariable long id, HttpServletRequest request) {
    return media.original(accounts.current(request), id);
  }

  @GetMapping("/file/{id}")
  ResponseEntity<Resource> file(@PathVariable long id, HttpServletRequest request) {
    return media.open(accounts.current(request), id);
  }

  @GetMapping("/android.apk")
  ResponseEntity<Resource> apk() {
    var packaged = java.nio.file.Path.of("android/senzhi-field.apk").toFile();
    var built = java.nio.file.Path.of("android/app/build/outputs/apk/debug/app-debug.apk").toFile();
    Resource f =
        new org.springframework.core.io.FileSystemResource(
            built.isFile() && built.lastModified() >= packaged.lastModified() ? built : packaged);
    if (!f.exists()) throw Problem.missing();
    return ResponseEntity.ok()
        .header("Content-Disposition", "attachment; filename=senzhi-field.apk")
        .contentType(MediaType.parseMediaType("application/vnd.android.package-archive"))
        .body(f);
  }

  @GetMapping("/desktop-location.java")
  ResponseEntity<Resource> desktopLocation() {
    Resource source =
        new org.springframework.core.io.FileSystemResource(
            "android/app/src/main/java/cn/senzhi/mobile/PortalGateway.java");
    if (!source.exists()) throw Problem.missing();
    return ResponseEntity.ok()
        .header("Content-Disposition", "attachment; filename=PortalGateway.java")
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .body(source);
  }
}
