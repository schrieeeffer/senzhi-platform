<%@ page contentType="text/html;charset=UTF-8" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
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
            <c:if test="${not empty sessionScope.savedDraft}">
                <p role="status">已保存草稿“<c:out value="${sessionScope.savedDraft}"/>”</p>
                <c:remove var="savedDraft" scope="session"/>
            </c:if>
            <a class="btn primary" href="/practice/observations?edit=new">新增观察草稿</a>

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
                    <c:forEach items="${records}" var="r">
                        <li data-id="${r.id}">
                            <a href="/#item/${r.id}"><c:out value="${r.title}"/></a>
                            <span><c:out value="${r.state}"/></span>
                        </li>
                    </c:forEach>
                </ul>
            </section>
        </main>

        <div id="toasts" aria-live="polite"></div>
        <dialog id="modal"></dialog>
        <script type="module" src="${applicationScope.uiBase}pages/observations/observation-list.js"></script>
    </body>
</html>
