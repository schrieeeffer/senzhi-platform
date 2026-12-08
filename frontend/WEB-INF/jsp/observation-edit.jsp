<%@ page contentType="text/html;charset=UTF-8" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%--
  编辑观察草稿由服务器渲染。阅读顺序是 ObservationServlet.doGet 放入 request 属性，本 JSP 用这些属性生成 HTML。
  点击保存时浏览器把表单直接提交给 ObservationServlet.doPost。浏览器入口是 /practice/observations。
--%>
<!doctype html>
<html lang="zh-CN">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>编辑个人观察</title>
        <link rel="stylesheet" href="${applicationScope.uiBase}css/main.css">
    </head>
    <body>
        <main data-view="frontend/WEB-INF/jsp/observation-edit.jsp" class="paper">
            <%-- 返回链接发起 GET，ObservationServlet.doGet 读取当前用户的记录并转给 observations.jsp。 --%>
            <a href="/practice/observations">返回观察手记</a>
            <h1>编辑观察草稿</h1>

            <%--
              ObservationServlet.doGet 放入的 record 提供 id、title、body 的初值。
              保存时浏览器直接 POST 给同一 Servlet 的 doPost，保存成功后回到列表。
            --%>
            <form method="post" action="/practice/observations">
                <input type="hidden" name="id" value="${record.id}">

                <label>
                    标题
                    <input
                        name="title"
                        maxlength="160"
                        required
                        value="<c:out value='${record.title}'/>"
                    >
                </label>

                <label>
                    现场描述
                    <textarea name="body" maxlength="5000"><c:out value="${record.body}"/></textarea>
                </label>

                <button class="primary">保存草稿</button>
            </form>
        </main>
    </body>
</html>
