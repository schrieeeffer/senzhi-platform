package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@EnableScheduling
@RequestMapping("/api/delivery")
public class Delivery {
  final Accounts users;
  final JdbcTemplate db;
  final String mailKey, from, sid, token, number, mailUrl, smsBase;
  final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

  Delivery(
      Accounts users,
      JdbcTemplate db,
      @Value("${SENZHI_RESEND_KEY:}") String mailKey,
      @Value("${SENZHI_MAIL_FROM:}") String from,
      @Value("${SENZHI_TWILIO_SID:}") String sid,
      @Value("${SENZHI_TWILIO_TOKEN:}") String token,
      @Value("${SENZHI_SMS_FROM:}") String number,
      @Value("${SENZHI_MAIL_ENDPOINT:https://api.resend.com/emails}") String mailUrl,
      @Value("${SENZHI_SMS_ENDPOINT:https://api.twilio.com}") String smsBase) {
    this.users = users;
    this.db = db;
    this.mailKey = mailKey;
    this.from = from;
    this.sid = sid;
    this.token = token;
    this.number = number;
    this.mailUrl = mailUrl;
    this.smsBase = smsBase;
  }

  boolean configured(String kind) {
    return kind.equals("email")
        ? !mailKey.isBlank() && !from.isBlank()
        : !sid.isBlank() && !token.isBlank() && !number.isBlank();
  }

  /**
   * account.js 打开通知投递设置时读取当前用户偏好与投递记录。pref 用来回填开关，
   * emailLive、smsLive 和 events 分别显示通道状态与记录。
   */
  @GetMapping
  Values preferences(HttpServletRequest req) {
    Actor a = users.current(req);
    a.requireLogin();
    var rows =
        db.queryForList("select email_on,sms_on,phone from delivery_pref where owner_id=?", a.id());
    return Values.of(
        "pref",
        rows.isEmpty() ? Map.of() : rows.get(0),
        "emailLive",
        configured("email"),
        "smsLive",
        configured("sms"),
        "events",
        db.queryForList(
            "select o.channel,o.status,o.touched,n.title from notify_outbox o join item n on"
                + " n.id=o.notice_id where n.owner_id=? order by o.id desc limit 30",
            a.id()));
  }

  /**
   * account.js 提交 email、sms 开关和 phone。这里校验号码并写入 delivery_pref，
   * 返回 ok 后前端刷新并重新读取偏好。
   */
  @Transactional
  @PostMapping
  public Values save(@RequestBody Values v, HttpServletRequest req) {
    Actor a = users.current(req);
    a.requireLogin();
    String phone = v.text("phone", 24);
    Problem.check(!v.flag("email") || !a.email().isBlank(), "请先在个人资料中保存邮箱");
    Problem.check(
        phone.isEmpty() && !v.flag("sms") || phone.matches("[+][1-9][0-9]{6,14}"), "短信号码需含国际区号");
    db.update(
        "merge into delivery_pref(owner_id,email_on,sms_on,phone) key(owner_id) values(?,?,?,?)",
        a.id(),
        v.flag("email"),
        v.flag("sms"),
        phone);
    return Values.of("ok", true);
  }

  static void enqueue(JdbcTemplate db, long notice, long owner) {
    db.update(
        "insert into notify_outbox(notice_id,channel,status) select ?,'email','待投递' from"
            + " delivery_pref where owner_id=? and email_on",
        notice,
        owner);
    db.update(
        "insert into notify_outbox(notice_id,channel,status) select ?,'sms','待投递' from"
            + " delivery_pref where owner_id=? and sms_on",
        notice,
        owner);
  }

  @Scheduled(initialDelay = 5000, fixedDelay = 7000)
  public void tick() {
    db.update(
        "update notify_outbox set status='需核对' where status='发送中' and touched <"
            + " dateadd(minute,-3,current_timestamp)");
    var rows =
        db.queryForList(
            """
select o.id,o.channel,u.email,u.active,p.phone,p.email_on,p.sms_on from notify_outbox o join item n on n.id=o.notice_id
join app_user u on u.id=n.owner_id join delivery_pref p on p.owner_id=u.id where o.status='待投递' order by o.id limit 15
""");
    for (var r : rows) {
      var id = ((Number) r.get("id")).longValue();
      var kind = r.get("channel").toString();
      if (db.update(
              "update notify_outbox set status='发送中',touched=current_timestamp where id=? and"
                  + " status='待投递'",
              id)
          != 1) continue;
      String status;
      if (!Boolean.TRUE.equals(r.get("active"))
          || !Boolean.TRUE.equals(r.get(kind.equals("email") ? "email_on" : "sms_on")))
        status = "用户已关闭";
      else if (!configured(kind)) status = "沙箱已收件";
      else
        try {
          status = send(kind, id, r) ? "服务商已受理" : "服务商拒绝";
        } catch (Exception e) {
          status = "需核对";
        }
      db.update(
          "update notify_outbox set status=?,touched=current_timestamp where id=?", status, id);
    }
  }

  boolean send(String kind, long id, Map<String, Object> r) throws Exception {
    String body = "森知平台有新的业务通知，请登录个人工作台查看。";
    HttpRequest.Builder request = HttpRequest.newBuilder().timeout(Duration.ofSeconds(12));
    if (kind.equals("email")) {
      String content =
          Values.of("from", from, "to", List.of(r.get("email")), "subject", "森知业务通知", "text", body)
              .json();
      request
          .uri(URI.create(mailUrl))
          .header("Authorization", "Bearer " + mailKey)
          .header("Idempotency-Key", "senzhi-mail-" + id)
          .header("Content-Type", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(content));
    } else {
      String auth =
          Base64.getEncoder().encodeToString((sid + ":" + token).getBytes(StandardCharsets.UTF_8));
      String data =
          "From=" + enc(number) + "&To=" + enc(r.get("phone").toString()) + "&Body=" + enc(body);
      request
          .uri(URI.create(smsBase + "/2010-04-01/Accounts/" + sid + "/Messages.json"))
          .header("Authorization", "Basic " + auth)
          .header("Content-Type", "application/x-www-form-urlencoded")
          .POST(HttpRequest.BodyPublishers.ofString(data));
    }
    int status = http.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    return status >= 200 && status < 300;
  }

  String enc(String text) {
    return URLEncoder.encode(text, StandardCharsets.UTF_8);
  }
}
