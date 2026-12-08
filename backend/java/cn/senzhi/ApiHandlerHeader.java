package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 在浏览器的网络面板中，可以从 API 响应直接找到实际处理这次请求的 Java 方法。 */
@Configuration
class ApiHandlerHeader implements WebMvcConfigurer, HandlerInterceptor {
  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(this).addPathPatterns("/api/**");
  }

  @Override
  public boolean preHandle(
      HttpServletRequest request, HttpServletResponse response, Object handler) {
    if (handler instanceof HandlerMethod method) {
      // 浏览器开发者工具的 Network 面板可查看 X-Senzhi-Handler。值由 Spring 实际选中的控制器类名和方法名组成。
      response.setHeader(
          "X-Senzhi-Handler",
          method.getMethod().getDeclaringClass().getSimpleName()
              + "."
              + method.getMethod().getName());
    }
    return true;
  }
}
