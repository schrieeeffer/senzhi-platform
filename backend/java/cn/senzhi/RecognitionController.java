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

  /**
   * 图片和声音页面共用的 identify.js 提交文件 assetId、识别类别 category 和所选引擎 engine。
   * Knowledge.identify 读取文件并执行相应识别。返回记录的 id 打开结果页，
   * details 提供候选、计数框或声音结果。
   */
  @PostMapping("/create/identify")
  Object identify(@RequestBody Values fields, HttpServletRequest request) {
    return knowledge.identify(accounts.current(request), fields);
  }

  /**
   * 游客预览用 type 区分图像与声音，用 category 选择类别。Knowledge.guestExample 查馆藏样本，
   * 识别页用返回值展示样本、方法和预览结果。
   */
  @GetMapping("/demo/identify")
  Object guestExample(@RequestParam String type, @RequestParam(defaultValue = "") String category) {
    return knowledge.guestExample(type, category);
  }

  /**
   * 声音辨识页的下载链接直接请求此处。BirdRecordings.coverageCsv 整理鸟声覆盖情况，
   * 浏览器接收 UTF-8 CSV 文件。
   */
  @GetMapping("/bird-audio/coverage.csv")
  ResponseEntity<byte[]> birdCoverage() {
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
        .header("Content-Disposition", "attachment; filename=senzhi-bird-coverage.csv")
        .body(BirdRecordings.coverageCsv(store).getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }
}
