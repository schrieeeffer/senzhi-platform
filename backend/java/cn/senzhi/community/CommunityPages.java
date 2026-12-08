package cn.senzhi.community;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;

/** Stable browser URLs for opening the forum and sharing a discussion. */
@Controller
public class CommunityPages {
  /**
   * 浏览器直接打开社区地址时，在服务器内转到 index.html。前端路由接管后，
   * 信息流向 CommunityController.feed 请求帖子。
   */
  @GetMapping("/community")
  public String home() {
    return "forward:/index.html";
  }

  /**
   * 帖子外链把 id 写进地址。这里重定向到带该编号的 thread 路由，
   * 页面再向 CommunityController.post 读取正文。
   */
  @GetMapping("/community/posts/{id}")
  public String permalink(@PathVariable long id) {
    return "redirect:/community#thread/" + id;
  }
}
