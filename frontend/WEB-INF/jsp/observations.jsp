<%@ page contentType="text/html;charset=UTF-8" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%--
  个人观察手记由服务器渲染。阅读顺序是 ObservationServlet.doGet 放入 request 属性，本 JSP 用这些属性生成 HTML。
  列表的增强脚本在 frontend/pages/observations/observation-list.js。浏览器入口是 /practice/observations。
--%>
<!doctype html>
<html lang="zh-CN">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>个人观察手记 · 森知</title>
        <link rel="stylesheet" href="${applicationScope.uiBase}css/main.css">
    </head>
    <body>
        <main data-view="frontend/WEB-INF/jsp/observations.jsp" class="paper">
            <a href="/#workspace">返回工作台</a>
            <h1>个人观察手记</h1>
            <p><c:out value="${applicationScope.platformName}"/> · <c:out value="${requestScope.name}"/></p>
            <%-- ObservationServlet.doPost 保存成功后把草稿标题写入会话的 savedDraft。此处显示一次后移除。 --%>
            <c:if test="${not empty sessionScope.savedDraft}">
                <p role="status">已保存草稿“<c:out value="${sessionScope.savedDraft}"/>”</p>
                <c:remove var="savedDraft" scope="session"/>
            </c:if>
            <%--
              edit=new 交给 ObservationServlet.doGet。
              它创建空的 ObservationBean 并交给 observation-edit.jsp 显示新增表单。
            --%>
            <a class="btn primary" href="/practice/observations?edit=new">新增观察草稿</a>

            <%-- 普通 GET 表单把 q、sort 和 size 等查询条件交给 ObservationServlet.doGet，由 JDBC 查询当前用户的记录。 --%>
            <form class="filters" method="get" action="/practice/observations">
                <label>
                    标题关键词
                    <input name="q" maxlength="160" value="<c:out value='${query}'/>">
                </label>
                <label>
                    排序
                    <select name="sort">
                        <option value="recent">最近更新</option>
                        <option value="name" ${sortOrder=='name'?'selected':''}>标题</option>
                    </select>
                </label>
                <input type="hidden" name="size" value="${pageSize}">
                <button>查询</button>
            </form>

            <section
                id="practice-list"
                data-page="${pageNumber}"
                data-size="${pageSize}"
                data-total="${total}"
            >
                <p>共 ${total} 条，第 ${pageNumber} 页</p>
                <ul>
                    <%--
                      ObservationServlet 将查询结果放入 request 的 records。循环一次取一条 ObservationBean，
                      读取 id、title、state 生成这一行。
                    --%>
                    <c:forEach items="${records}" var="r">
                        <li data-id="${r.id}">
                            <a href="/#item/${r.id}"><c:out value="${r.title}"/></a>
                            <span><c:out value="${r.state}"/></span>
                        </li>
                    </c:forEach>
                </ul>
            </section>
        </main>

        <template id="toast-notice" data-dom-template><div class="toast"></div></template>
        <div id="toasts" aria-live="polite"></div>
        <dialog id="modal"></dialog>
        <script type="module" src="${applicationScope.uiBase}pages/observations/observation-list.js"></script>
    </body>
</html>
