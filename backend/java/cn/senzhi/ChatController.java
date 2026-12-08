package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

/** 自然问答。Knowledge 根据会话、模型选择和知识检索设置回答。 */
@RestController
@RequestMapping("/api")
public class ChatController {
  private final Accounts accounts;
  private final Knowledge knowledge;

  ChatController(Accounts accounts, Knowledge knowledge) {
    this.accounts = accounts;
    this.knowledge = knowledge;
  }

  @PostMapping("/create/message")
  Object ask(@RequestBody Values fields, HttpServletRequest request) {
    return knowledge.ask(accounts.current(request), fields);
  }

  @GetMapping("/chat/history")
  Object chatHistory(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      HttpServletRequest request) {
    return knowledge.history(accounts.current(request), q, page);
  }
}
