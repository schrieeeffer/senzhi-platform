package cn.senzhi;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

@RestControllerAdvice
public class ErrorHandling {
  // 分区重叠时把冲突区域及 confirmation 随 HTTP 409 交回 api.js。
  // zone-overlap.js 读取异常的 details 供用户确认后重新提交。
  @ExceptionHandler(ZoneOverlap.class)
  ResponseEntity<?> overlap(ZoneOverlap e) {
    return ResponseEntity.status(409)
        .body(
            Values.of(
                "code",
                "zone_overlap",
                "error",
                e.getMessage(),
                "zones",
                e.names,
                "confirmation",
                e.confirmation));
  }

  @ExceptionHandler(cn.senzhi.ai.OllamaClient.Failure.class)
  ResponseEntity<?> inferenceUnavailable(cn.senzhi.ai.OllamaClient.Failure error) {
    return ResponseEntity.status(503).body(Values.of("error", error.getMessage()));
  }

  // 业务拒绝用 HTTP 状态和 error 文本传回。frontend/api.js 读取它们，页面的失败处理显示具体原因。
  @ExceptionHandler(Problem.class)
  ResponseEntity<?> problem(Problem e) {
    return ResponseEntity.status(e.status).body(Values.of("error", e.getMessage()));
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ResponseEntity<?> large() {
    return ResponseEntity.status(413).body(Values.of("error", "文件超过 12 MiB 上限"));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<?> integrity() {
    return ResponseEntity.status(409).body(Values.of("error", "记录已存在或仍有业务关联，请刷新核对"));
  }

  @ExceptionHandler({
    org.springframework.http.converter.HttpMessageNotReadableException.class,
    org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
    java.time.format.DateTimeParseException.class
  })
  ResponseEntity<?> invalid() {
    return ResponseEntity.badRequest().body(Values.of("error", "参数或日期格式无效"));
  }
}
