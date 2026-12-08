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

  @GetMapping("/me")
  Object me(HttpServletRequest request) {
    return accounts.current(request);
  }

  @PostMapping("/auth/register")
  Object register(@RequestBody Values fields) {
    return accounts.register(fields);
  }

  @PostMapping("/auth/login")
  Object login(@RequestBody Values fields, HttpServletRequest request) {
    return accounts.login(fields, request);
  }

  @PostMapping("/auth/reset")
  Object reset(@RequestBody Values fields) {
    accounts.reset(fields);
    return Map.of("ok", true);
  }

  @PostMapping("/auth/logout")
  Object logout(HttpServletRequest request) {
    HttpSession s = request.getSession(false);
    if (s != null) s.invalidate();
    return Map.of("ok", true);
  }

  @PostMapping("/profile")
  Object profile(@RequestBody Values fields, HttpServletRequest request) {
    return accounts.profile(accounts.current(request), fields);
  }
}
