package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** 登录、注册、找回密码和个人资料。认证和会话由 Accounts 处理。 */
@RestController
@RequestMapping("/api")
public class AuthController {
  private final Accounts accounts;

  AuthController(Accounts accounts) {
    this.accounts = accounts;
  }

  /**
   * 页面启动时带上会话 Cookie。Accounts.current 读取会话里的 uid，
   * 返回的 Actor 由 app.js 决定导航与当前身份。
   */
  @GetMapping("/me")
  Object me(HttpServletRequest request) {
    return accounts.current(request);
  }

  /**
   * 注册表单提交 login、name、email、password。Accounts.register 写入账号，返回 user 和 recovery，
   * auth-form.js 把恢复码交给注册结果页。
   */
  @PostMapping("/auth/register")
  Object register(@RequestBody Values fields) {
    return accounts.register(fields);
  }

  /**
   * 登录表单把 login、password 交给 Accounts.login。它核对账号、建立会话并返回 Actor，
   * auth-form.js 用这个用户对象进入工作台。
   */
  @PostMapping("/auth/login")
  Object login(@RequestBody Values fields, HttpServletRequest request) {
    return accounts.login(fields, request);
  }

  /**
   * 找回密码表单把 login、recovery 和新 password 交给 Accounts.reset。校验恢复码并保存新密码后返回 ok，
   * 前端打开登录页。
   */
  @PostMapping("/auth/reset")
  Object reset(@RequestBody Values fields) {
    accounts.reset(fields);
    return Map.of("ok", true);
  }

  /** 退出按钮带上当前会话。这里使会话失效并返回 ok，ui.js 随后清除页面中保存的用户身份。 */
  @PostMapping("/auth/logout")
  Object logout(HttpServletRequest request) {
    HttpSession s = request.getSession(false);
    if (s != null) s.invalidate();
    return Map.of("ok", true);
  }

  /**
   * 个人资料表单把 name、email 交给 Accounts.profile。它保存后重新读取 Actor，
   * account.js 用这个对象更新页面上的姓名和联系方式。
   */
  @PostMapping("/profile")
  Object profile(@RequestBody Values fields, HttpServletRequest request) {
    return accounts.profile(accounts.current(request), fields);
  }
}
