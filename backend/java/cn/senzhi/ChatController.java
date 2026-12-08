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

  /**
   * chat.js 提交 question、已有会话的 sessionId 和检索/生成选项，有图时还带 assetId。
   * Knowledge.ask 转交 ConversationService.ask，回复的 body 供渲染，parentId 是会话编号。
   */
  @PostMapping("/create/message")
  Object ask(@RequestBody Values fields, HttpServletRequest request) {
    return knowledge.ask(accounts.current(request), fields);
  }

  /**
   * 聊天侧栏把搜索词 q 和页码交给 Knowledge.history。
   * 返回的 rows 和 total 用来显示用户自己的会话和翻页按钮。
   */
  @GetMapping("/chat/history")
  Object chatHistory(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      HttpServletRequest request) {
    return knowledge.history(accounts.current(request), q, page);
  }
}
