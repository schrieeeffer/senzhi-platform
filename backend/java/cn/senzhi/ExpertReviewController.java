package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

/** 将识别结果提交给专家复核，关联原观察和鉴定依据。 */
@RestController
@RequestMapping("/api")
public class ExpertReviewController {
  private final Accounts accounts;
  private final Workflows workflows;

  ExpertReviewController(Accounts accounts, Workflows workflows) {
    this.accounts = accounts;
    this.workflows = workflows;
  }

  /**
   * 复核申请把识别记录 id 放在路径里，日期、数量、生境、地点、说明和专家编号放在请求体。
   * Workflows.reviewResult 关联观察记录并返回复核单，request-review.js 用其 id 打开详情。
   */
  @PostMapping("/identify/{id}/review")
  Object reviewResult(@PathVariable long id, @RequestBody Values data, HttpServletRequest request) {
    return workflows.reviewResult(accounts.current(request), id, data);
  }
}
