package cn.senzhi;

import jakarta.servlet.*;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.sql.*;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.web.context.support.WebApplicationContextUtils;

@WebServlet("/practice/observations")
public class ObservationServlet extends HttpServlet {
  private Accounts accounts;
  private DataSource dataSource;

  @Override
  public void init() {
    var context = WebApplicationContextUtils.getRequiredWebApplicationContext(getServletContext());
    accounts = context.getBean(Accounts.class);
    dataSource = context.getBean(DataSource.class);
    getServletContext().setAttribute("platformName", "森知");
  }

  /**
   * 浏览器直接访问 /practice/observations。edit 参数选择编辑表单，q、sort、page、size 选择列表。
   * 这里用 JDBC 读取数据，再把 request 属性交给相应 JSP 生成 HTML。
   */
  protected void doGet(HttpServletRequest req, HttpServletResponse res)
      throws ServletException, IOException {
    Actor a = accounts.current(req);
    if (!a.signedIn()) {
      res.sendRedirect("/#login");
      return;
    }
    req.setAttribute("name", a.name());
    try (Connection c = dataSource.getConnection()) {
      String id = req.getParameter("edit");
      if (id != null) {
        ObservationBean bean = new ObservationBean();
        if (!id.equals("new"))
          try (PreparedStatement p =
              c.prepareStatement(
                  "select id,title,body,state from item where id=? and kind='observation' and"
                      + " owner_id=? and state='草稿' and not deleted")) {
            p.setLong(1, Long.parseLong(id));
            p.setLong(2, a.id());
            try (ResultSet r = p.executeQuery()) {
              if (!r.next()) {
                res.sendError(403);
                return;
              }
              bean = bean(r);
            }
          }
        // 把一条 ObservationBean 命名为 record，下一行转给 observation-edit.jsp，其输入框按属性名取值。
        req.setAttribute("record", bean);
        req.getRequestDispatcher("/WEB-INF/jsp/observation-edit.jsp").forward(req, res);
      } else {
        list(req, res, c, a.id());
        req.getRequestDispatcher("/WEB-INF/jsp/observations.jsp").forward(req, res);
      }
    } catch (SQLException e) {
      throw new ServletException(e);
    } catch (NumberFormatException e) {
      res.sendError(400);
    }
  }

  private void list(HttpServletRequest req, HttpServletResponse res, Connection c, long owner)
      throws SQLException {
    String q = Objects.toString(req.getParameter("q"), "").strip();
    if (q.length() > 160) q = q.substring(0, 160);
    String sizeValue = req.getParameter("size");
    if (sizeValue == null && req.getCookies() != null)
      for (Cookie cookie : req.getCookies())
        if ("SENZHI_PRACTICE_SIZE".equals(cookie.getName())) sizeValue = cookie.getValue();
    int size =
        List.of("8", "10", "20", "50", "100").contains(Objects.toString(sizeValue, ""))
            ? Integer.parseInt(sizeValue)
            : 10;
    Cookie pref = new Cookie("SENZHI_PRACTICE_SIZE", String.valueOf(size));
    pref.setPath("/practice");
    pref.setMaxAge(2592000);
    pref.setHttpOnly(true);
    res.addCookie(pref);
    String where =
        " from item where kind='observation' and owner_id=? and not deleted and"
            + " locate(lower(?),lower(title))>0";
    int count;
    try (PreparedStatement ps = c.prepareStatement("select count(*)" + where)) {
      ps.setLong(1, owner);
      ps.setString(2, q);
      try (ResultSet rs = ps.executeQuery()) {
        rs.next();
        count = rs.getInt(1);
      }
    }
    int last = Math.max(1, (count + size - 1) / size);
    int page =
        Math.max(
            1, Math.min(last, Integer.parseInt(Objects.toString(req.getParameter("page"), "1"))));
    String sort = "name".equals(req.getParameter("sort")) ? "name" : "recent";
    String order = sort.equals("name") ? "title,id" : "updated_at desc,id desc";
    var rows = new ArrayList<ObservationBean>();
    try (PreparedStatement ps =
        c.prepareStatement(
            "select id,title,body,state" + where + " order by " + order + " limit ? offset ?")) {
      ps.setLong(1, owner);
      ps.setString(2, q);
      ps.setInt(3, size);
      ps.setInt(4, (page - 1) * size);
      try (ResultSet rs = ps.executeQuery()) {
        while (rs.next()) rows.add(bean(rs));
      }
    }
    // 列表 JSP 用 records 逐行生成 HTML，
    // 同时取下面的 total、pageNumber、pageSize、query、sortOrder 渲染翻页与筛选。
    req.setAttribute("records", rows);
    req.setAttribute("total", count);
    req.setAttribute("pageNumber", page);
    req.setAttribute("pageSize", size);
    req.setAttribute("query", q);
    req.setAttribute("sortOrder", sort);
  }

  private ObservationBean bean(ResultSet r) throws SQLException {
    ObservationBean b = new ObservationBean();
    b.setId(r.getLong(1));
    b.setTitle(r.getString(2));
    b.setBody(r.getString(3));
    b.setState(r.getString(4));
    return b;
  }

  /**
   * observation-edit.jsp 的普通 HTML 表单提交 id、title、body。这里通过 JDBC 新增或更新当前用户的草稿，
   * 把 savedDraft 写入会话，再重定向到列表。
   */
  protected void doPost(HttpServletRequest req, HttpServletResponse res)
      throws IOException, ServletException {
    Actor a = accounts.current(req);
    if (!a.signedIn()) {
      res.sendError(401);
      return;
    }
    req.setCharacterEncoding("UTF-8");
    String title = Objects.toString(req.getParameter("title"), "").strip(),
        body = Objects.toString(req.getParameter("body"), "").strip();
    if (title.isEmpty() || title.length() > 160 || body.length() > 5000) {
      res.sendError(400, "标题或记录长度不合要求");
      return;
    }
    long editId;
    try {
      editId = Long.parseLong(Objects.toString(req.getParameter("id"), ""));
    } catch (NumberFormatException e) {
      res.sendError(400, "观察编号无效");
      return;
    }
    boolean add = editId == 0;
    try (Connection c = dataSource.getConnection();
        PreparedStatement p =
            c.prepareStatement(
                add
                    ? "insert into item(title,body,owner_id,kind,state)"
                        + " values(?,?,?,'observation','草稿')"
                    : "update item set"
                        + " title=?,body=?,updated_at=current_timestamp,version=version+1 where"
                        + " owner_id=? and id=? and kind='observation' and state='草稿' and not"
                        + " deleted")) {
      p.setString(1, title);
      p.setString(2, body);
      p.setLong(3, a.id());
      if (!add) p.setLong(4, editId);
      if (p.executeUpdate() != 1) {
        res.sendError(403);
        return;
      }
      // 提交后跳转会产生新请求，因此用 session 传一次成功提示，由 observations.jsp 读取并移除。
      req.getSession().setAttribute("savedDraft", title);
      res.sendRedirect("/practice/observations");
    } catch (SQLException e) {
      throw new ServletException(e);
    }
  }
}
