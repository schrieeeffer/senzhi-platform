package cn.senzhi.ai;

import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ai")
public class ModelStatusController {
  private final OllamaClient inference;

  public ModelStatusController(OllamaClient inference) {
    this.inference = inference;
  }

  /**
   * chat.js 和识别页读取可用模型。OllamaClient.status 汇总文字与视觉能力，
   * 页面用返回的模型名和可用状态填选择框。
   */
  @GetMapping("/models")
  public Map<String, Object> models() {
    return inference.status();
  }
}
