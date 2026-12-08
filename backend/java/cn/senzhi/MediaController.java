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

  /**
   * file-upload.js 用 multipart 表单的 file 字段交来文件。
   * MediaService.upload 保存文件并返回 id、filename、mime、bytes，后续业务表单把该编号作为 assetId 使用。
   */
  @PostMapping("/upload")
  Object upload(@RequestParam("file") MultipartFile f, HttpServletRequest request)
      throws IOException {
    return media.upload(accounts.current(request), f);
  }

  /** 原件下载链接在路径中传文件 id。MediaService.original 校验访问权限并读取原件，浏览器收到文件字节。 */
  @GetMapping("/file/{id}/original")
  ResponseEntity<Resource> original(@PathVariable long id, HttpServletRequest request) {
    return media.original(accounts.current(request), id);
  }

  /**
   * 图片、音频和附件链接在路径中给出文件 id。MediaService.open 核对可见性并返回内容与媒体类型，
   * 浏览器据此展示、播放或下载。
   */
  @GetMapping("/file/{id}")
  ResponseEntity<Resource> file(@PathVariable long id, HttpServletRequest request) {
    return media.open(accounts.current(request), id);
  }

  /** 网页的安卓下载链接请求这个地址。这里定位 APK 并以附件返回，由浏览器保存供安装。 */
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

  /** 桌面定位工具的下载链接请求这个地址。这里返回 PortalGateway.java 源文件供用户保存。 */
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
