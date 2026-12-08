package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Service;

/** 专家提问与观察复核的状态流转。每次变更和通知在 Workflows.act 的同一事务中保存。 */
@Service
class ExpertCases {
  private final Accounts accounts;
  private final Store store;

  ExpertCases(Accounts accounts, Store store) {
    this.accounts = accounts;
    this.store = store;
  }

  Item countSource(Item observation) {
    Long identifyId = observation.getDetails().id("identifyId");
    if (identifyId == null) return null;
    Item source = store.mapper().one(identifyId);
    return source != null && "identify".equals(source.kind) && "无人机目标计数".equals(source.category)
        ? source
        : null;
  }

  Item transition(
      Actor actor, Item record, String command, Values fields, String reason, Long attachmentId) {
    if (!Set.of("question", "review").contains(record.kind)) throw Problem.bad("无此状态操作");
    boolean review = record.kind.equals("review");
    switch (command) {
      case "assign" -> {
        actor.require("ADMIN", "SUPER");
        store.audit().actingAs(actor, "ADMIN");
        store.expect(record, "待分配");
        Actor expert = accounts.get(fields.requireId("assigneeId"));
        Problem.check(expert.is("EXPERT", "SUPER"), "须指定已认证专家");
        record.assigneeId = expert.id();
        store.state(actor, record, "待接收", "已分派");
      }
      case "accept", "reject" -> {
        store.expert(actor, record);
        store.expect(record, "待接收");
        if (command.equals("reject")) {
          record.assigneeId = null;
          reason = fields.need("reason", 800);
        }
        store.state(actor, record, command.equals("accept") ? "处理中" : "待分配", reason);
      }
      case "more", "answer" -> {
        store.expert(actor, record);
        store.expect(record, "处理中");
        reason = fields.need("reason", 1200);
        String next = command.equals("more") ? "待补充" : "已答复";
        store.reply(actor, record, next, reason, attachmentId);
        if (review && command.equals("answer")) {
          String verdict = fields.need("verdict", 20);
          Problem.check(Set.of("确认", "暂不能确定").contains(verdict), "无效鉴定结论");
          Item observation = store.locked(record.parentId);
          Values details = observation.getDetails();
          details.put("conclusion", reason);
          details.put("verdict", verdict);
          details.put("expert", actor.name());
          record.uniqueKey = null;
          Item count = countSource(observation);
          if (verdict.equals("确认") && count != null) {
            Problem.check(!fields.str("reviewedCount").isBlank(), "请填写专家核定数量");
            int quantity = fields.integer("reviewedCount", -1, 0, 100000);
            details.put("reviewedCount", quantity);
            Values reviewDetails = record.getDetails();
            reviewDetails.put("reviewedCount", quantity);
            record.details(reviewDetails);
          } else if (verdict.equals("确认")) {
            observation.speciesId = fields.requireId("speciesId");
            store.raw(observation.speciesId, "species");
            observation.publicView = details.flag("publicRequested") && observation.taskId == null;
            store
                .db()
                .update(
                    "update item set species_id=?,public_view=? where kind='sample' and parent_id=?"
                        + " and not deleted",
                    observation.speciesId,
                    observation.publicView,
                    observation.id);
          }
          observation.details(details);
          store.state(
              actor,
              observation,
              verdict.equals("确认") && observation.taskId == null ? "已通过" : observation.state,
              reason);
        }
        store.state(actor, record, next, reason);
      }
      case "supplement" -> {
        store.own(actor, record);
        store.expect(record, "待补充");
        store.reply(actor, record, "补充材料", fields.need("reason", 1200), attachmentId);
        store.state(actor, record, "处理中", "已补充");
      }
      case "close" -> {
        store.own(actor, record);
        store.expect(record, "已答复");
        record.publicView = !review && fields.flag("public");
        store.state(actor, record, "已关闭", "提问人确认");
      }
      default -> throw Problem.bad("无此操作");
    }
    store.notify(
        actor.id() == record.ownerId || command.equals("assign")
            ? record.assigneeId
            : record.ownerId,
        record,
        record.title + " · " + record.state);
    return record;
  }
}
