package cn.senzhi;

import jakarta.servlet.http.*;
import java.security.*;
import java.sql.*;
import java.util.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.*;
import org.springframework.jdbc.support.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Accounts {
  final JdbcTemplate db;
  final Audit audit;
  static final Set<String> ROLES = Set.of("USER", "EXPERT", "WORKER", "MANAGER", "ADMIN", "SUPER");
  static final SecureRandom RANDOM = new SecureRandom();

  Accounts(JdbcTemplate db, Audit audit) {
    this.db = db;
    this.audit = audit;
  }

  static String secret() {
    byte[] b = new byte[15];
    RANDOM.nextBytes(b);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  static String digest(String value, String salt) {
    try {
      PBEKeySpec spec =
          new PBEKeySpec(value.toCharArray(), Base64.getUrlDecoder().decode(salt), 120000, 256);
      try {
        return salt
            + "."
            + Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(
                    SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
                        .generateSecret(spec)
                        .getEncoded());
      } finally {
        spec.clearPassword();
      }
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  static String hash(String v) {
    return digest(v, secret());
  }

  static boolean matches(String v, String stored) {
    return MessageDigest.isEqual(
        digest(v, stored.split("[.]")[0]).getBytes(java.nio.charset.StandardCharsets.UTF_8),
        stored.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }

  static final RowMapper<Actor> MAPPER =
      (r, n) ->
          new Actor(
              r.getLong("id"),
              r.getString("login"),
              r.getString("name"),
              r.getString("role"),
              r.getObject("unit_id", Long.class),
              r.getString("email"));

  Actor get(long id) {
    return db.query("select * from app_user where id=? and active", MAPPER, id).stream()
        .findFirst()
        .orElseThrow(Problem::missing);
  }

  Actor current(HttpServletRequest req) {
    HttpSession s = req.getSession(false);
    if (s == null || !(s.getAttribute("uid") instanceof Long id)) return Actor.guest();
    List<Actor> u = db.query("select * from app_user where id=? and active", MAPPER, id);
    if (u.isEmpty()) {
      s.invalidate();
      return Actor.guest();
    }
    return u.get(0);
  }

  long add(
      String login,
      String pass,
      String recover,
      String name,
      String email,
      String role,
      Long unit) {
    KeyHolder k = new GeneratedKeyHolder();
    try {
      db.update(
          c -> {
            PreparedStatement ps =
                c.prepareStatement(
                    "insert into"
                        + " app_user(login,password_hash,recovery_hash,name,email,role,unit_id)"
                        + " values(?,?,?,?,?,?,?)",
                    new String[] {"id"});
            ps.setString(1, login);
            ps.setString(2, hash(pass));
            ps.setString(3, hash(recover));
            ps.setString(4, name);
            ps.setString(5, email);
            ps.setString(6, role);
            ps.setObject(7, unit);
            return ps;
          },
          k);
    } catch (DuplicateKeyException e) {
      throw Problem.conflict("该账号已被使用");
    }
    return k.getKey().longValue();
  }

  String password(Values in) {
    String p = in.need("password", 128);
    Problem.check(p.length() >= 8, "密码至少 8 位");
    return p;
  }

  String email(Values v) {
    String e = v.text("email", 150);
    Problem.check(e.isEmpty() || e.matches("[^@\\s]+@[^@\\s]+[.][^@\\s]+"), "邮箱格式不正确");
    return e;
  }

  @Transactional
  Values register(Values in) {
    String login = in.need("login", 48).toLowerCase(Locale.ROOT);
    Problem.check(login.matches("[a-z0-9_][a-z0-9_.-]{2,47}"), "账号需为 3–48 位字母、数字或下划线");
    Problem.check(!login.equals("admin"), "该账号保留给初始管理员");
    String recovery = secret();
    long id = add(login, password(in), recovery, in.need("name", 60), email(in), "USER", null);
    return Values.of("user", get(id), "recovery", recovery);
  }

  // AuthController.login 把表单字段传到这里。login 用来查 app_user，password 用来核对保存的哈希。
  // 成功后 uid 写进会话，返回的 Actor 交回浏览器。后续请求由 Accounts.current 识别身份。
  Actor login(Values in, HttpServletRequest request) {
    var list =
        db.queryForList(
            "select id,password_hash from app_user where login=? and active",
            in.need("login", 64).toLowerCase(Locale.ROOT));
    if (list.isEmpty()
        || !matches(in.text("password", 128), (String) list.get(0).get("password_hash")))
      throw new Problem(org.springframework.http.HttpStatus.UNAUTHORIZED, "账号或密码有误，或该账号已停用");
    long id = ((Number) list.get(0).get("id")).longValue();
    HttpSession prev = request.getSession(false);
    if (prev != null) prev.invalidate();
    request.getSession(true).setAttribute("uid", id);
    Actor a = get(id);
    audit.event(a, "登录", "账号", id, null, "成功", "");
    return a;
  }

  @Transactional
  void reset(Values in) {
    String login = in.need("login", 64).toLowerCase(Locale.ROOT);
    var rows =
        db.queryForList(
            "select id,recovery_hash from app_user where login=? and active for update", login);
    if (rows.isEmpty()
        || !matches(in.need("recovery", 120), (String) rows.get(0).get("recovery_hash")))
      throw Problem.bad("账号或恢复码无效");
    db.update("update app_user set password_hash=? where login=?", hash(password(in)), login);
  }

  @Transactional
  Actor profile(Actor a, Values v) {
    a.requireLogin();
    db.update(
        "update app_user set name=?,email=? where id=?", v.need("name", 60), email(v), a.id());
    return get(a.id());
  }

  boolean canManageTarget(Actor actor, String targetRole, Long targetUnit, boolean active) {
    if (actor.is("SUPER")) return true;
    if (actor.is("ADMIN")) return !Set.of("ADMIN", "SUPER").contains(targetRole);
    return actor.is("MANAGER") && active && Set.of("USER", "WORKER").contains(targetRole)
        && (targetUnit == null || Objects.equals(targetUnit, actor.unitId()));
  }

  @Transactional
  @Tracked
  public void authorize(Actor a, long id, Values v) {
    a.require("SUPER", "ADMIN", "MANAGER");
    db.queryForList("select name from app_setting where name='roles' for update");
    var row = db.queryForList("select role,unit_id,active from app_user where id=? for update", id);
    if (row.isEmpty()) throw Problem.missing();
    var old = row.get(0);
    if (v.containsKey("expectedRole")
        && (!Objects.equals(v.str("expectedRole"), old.get("role"))
            || !Objects.equals(v.id("expectedUnit"), old.get("unit_id"))
            || !Objects.equals(v.flag("expectedActive"), old.get("active"))))
      throw Problem.conflict("此账号的授权已改变，请刷新后重新确认");
    String before = (String) old.get("role"),
        role = v.str("role").isEmpty() ? before : v.str("role");
    boolean active = v.containsKey("active") ? v.flag("active") : (boolean) old.get("active");
    Long unit = v.containsKey("unitId") ? v.id("unitId") : (Long) old.get("unit_id");
    Problem.check(ROLES.contains(role), "无效角色");
    if (!canManageTarget(a, before, (Long) old.get("unit_id"), (boolean) old.get("active"))
        || !a.is("SUPER") && Set.of("SUPER", "ADMIN").contains(role)) throw Problem.forbidden();
    if (a.is("MANAGER")) {
      if (!Set.of("USER", "WORKER").contains(role) || !active
          || (!Objects.equals(unit, a.unitId())
              && !(unit == null
                  && role.equals("USER")
                  && Objects.equals(old.get("unit_id"), a.unitId())))) throw Problem.forbidden();
    }
    if (unit != null)
      Problem.check(
          db.queryForObject(
                  "select count(*) from item where id=? and kind='unit' and not deleted",
                  Integer.class,
                  unit)
              == 1,
          "单位无效");
    if (Set.of("MANAGER", "WORKER").contains(role)) Problem.check(unit != null, "单位角色必须关联单位");
    if (before.equals("SUPER") && (boolean) old.get("active") && (!active || !role.equals("SUPER")))
      Problem.check(
          db.queryForObject(
                  "select count(*) from app_user where active and role='SUPER'", Integer.class)
              > 1,
          "必须保留至少一名有效超级管理员");
    db.update("update app_user set role=?,active=?,unit_id=? where id=?", role, active, unit, id);
    audit.event(
        a, "调整账号授权", "账号", id, before, active ? role : "已停用", "单位 " + (unit == null ? "无" : unit));
  }
}
