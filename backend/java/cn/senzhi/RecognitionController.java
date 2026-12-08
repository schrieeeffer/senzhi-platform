package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 图片、个体、计数和声音辨识共用提交入口，游客可以读取公开示例。 */
@RestController
@RequestMapping("/api")
public class RecognitionController {
  private final Accounts accounts;
  private final Knowledge knowledge;
  private final Store store;

  RecognitionController(Accounts accounts, Knowledge knowledge, Store store) {
    this.accounts = accounts;
    this.knowledge = knowledge;
    this.store = store;
  }

  @PostMapping("/create/identify")
  Object identify(@RequestBody Values fields, HttpServletRequest request) {
    return knowledge.identify(accounts.current(request), fields);
  }

  @GetMapping("/demo/identify")
  Object guestExample(@RequestParam String type, @RequestParam(defaultValue = "") String category) {
    return knowledge.guestExample(type, category);
  }

  @GetMapping("/bird-audio/coverage.csv")
  ResponseEntity<byte[]> birdCoverage() {
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
        .header("Content-Disposition", "attachment; filename=senzhi-bird-coverage.csv")
        .body(BirdRecordings.coverageCsv(store).getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }
}
