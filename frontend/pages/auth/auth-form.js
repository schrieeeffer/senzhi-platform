import { apiPost } from "../../api.js";
import * as U from "../../ui.js";

// 表单字段在 login.html、register.html 和 reset.html 中定义。
export function bindAuthForm(form, kind, query, onRegistered) {
  const button = form.querySelector("[type=submit]");
  const caption = button.textContent;
  const error = form.querySelector("[data-error]");
  function fail(message, input) {
    error.textContent = message;
    error.hidden = false;
    input?.focus();
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    error.hidden = true;
    const values = U.formData(form);
    for (const input of form.querySelectorAll("input[required]")) {
      if (!input.value.trim()) return fail("请填写" + input.labels[0].textContent, input);
    }
    if (values.password.length < 8) return fail("密码至少 8 位", form.elements.password);
    button.disabled = true;
    button.textContent = "请稍候…";
    try {
      // action 来自当前 HTML 表单。登录的 login、password 交给 AuthController.login，返回用户交给 U.user。
      // 注册的 login、name、email、password 交给 AuthController.register，recovery 交给 onRegistered 显示。
      // 重置的 login、recovery、password 交给 AuthController.reset，成功后进入登录页。
      const result = await apiPost(form.getAttribute("action"), values);
      if (kind === "login") {
        sessionStorage.setItem("senzhi-last-login", result.login);
        U.user(result);
        const next =
          query.next && !["login", "register", "reset"].includes(query.next)
            ? query.next
            : result.role === "SUPER"
              ? "overview"
              : "workspace";
        U.go(next);
      } else if (kind === "reset") {
        U.toast("新密码已保存，请重新登录");
        U.go("login", query.next ? { next: query.next } : {});
      } else {
        onRegistered(result.recovery);
      }
    } catch (e) {
      if (kind === "login" && e.status === 401) {
        const known =
          sessionStorage.getItem("senzhi-last-login") === values.login.trim().toLowerCase();
        fail(
          known
            ? "请重新输入密码，或使用找回密码。"
            : "请重新输入密码，并核对账号。忘记密码可使用恢复码找回。",
          form.elements.password,
        );
      } else fail(e.message);
    } finally {
      button.disabled = false;
      button.textContent = caption;
    }
  };
}
