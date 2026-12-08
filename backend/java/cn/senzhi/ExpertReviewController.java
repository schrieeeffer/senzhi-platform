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

  @PostMapping("/identify/{id}/review")
  Object reviewResult(@PathVariable long id, @RequestBody Values data, HttpServletRequest request) {
    return workflows.reviewResult(accounts.current(request), id, data);
  }
}
