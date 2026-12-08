package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Service;

/** 记录详情的读请求。先检查访问权限，随后按记录类型一次组装页面要用的字段。 */
@Service
class RecordDetails {
  private final Store store;
  private final MediaService media;
  private final Reports reports;
  private final SpeciesProfileQuery speciesProfile;
  private final ExpertCases expertCases;

  RecordDetails(
      Store store,
      MediaService media,
      Reports reports,
      SpeciesProfileQuery speciesProfile,
      ExpertCases expertCases) {
    this.store = store;
    this.media = media;
    this.reports = reports;
    this.speciesProfile = speciesProfile;
    this.expertCases = expertCases;
  }

  Values read(Actor viewer, long id) {
    Item record = store.project(viewer, store.visible(viewer, id));
    Values result =
        Values.of(
            "row",
            record,
            "canDelete",
            store.removable(viewer, record),
            "files",
            store.attachments(id));
    // row、canDelete 和 files 是共用字段。下列方法把该类型独有的数据放入同一响应，
    // 例如物种档案、任务计划点和观察的补正历史。
    switch (record.kind) {
      case "species" -> speciesProfile.addTo(viewer, record, result);
      case "sample" -> addSampleFile(viewer, record, result);
      case "observation" -> addObservationRevisions(viewer, record, result);
      case "project" -> addProjectMembers(record, result);
      case "task" -> addTaskPlan(viewer, record, result);
      case "question", "session" -> addDiscussion(viewer, record, result);
      case "review" -> {
        addReviewCounts(record, result);
        addDiscussion(viewer, record, result);
      }
      case "post" -> {
        addDiscussion(viewer, record, result);
        addPostReactions(viewer, record, result);
      }
    }
    addVisibleHistory(viewer, record, result);
    return result;
  }

  private void addReviewCounts(Item record, Values result) {
    if (record.parentId != null) {
      Item source = expertCases.countSource(store.raw(record.parentId, "observation"));
      if (source != null) {
        Values counts = source.getDetails();
        result.put(
            "countReview",
            Values.of(
                "count", counts.get("count"), "correctedCount", counts.get("correctedCount")));
      }
    }
  }

  private void addSampleFile(Actor viewer, Item record, Values result) {
    if (record.assetId != null) {
      var m = media.metadata(viewer, record.assetId);
      result.put("canReadOriginal", media.canReadOriginal(viewer, record.assetId, m));
      result.put(
          "fileInfo",
          Values.of(
              "filename",
              m.get("filename"),
              "mime",
              m.get("mime"),
              "credit",
              m.get("credit"),
              "source",
              m.get("source_url"),
              "bytes",
              m.get("bytes")));
    }
  }

  // 读回观察时，revisions 交 record-detail.js 显示历次补正。
  // canReturnObservation 交 record-actions.js 决定是否显示“退回这条观察”。
  private void addObservationRevisions(Actor viewer, Item record, Values result) {
    if (record.taskId != null
        && (viewer.is("SUPER")
            || viewer.id() == record.ownerId
            || viewer.is("MANAGER") && Objects.equals(viewer.unitId(), record.unitId))) {
      result.put(
          "revisions",
          store
              .db()
              .query(
                  "select r.version,r.reason,r.created_at,r.snapshot,u.name from"
                      + " observation_revision r join app_user u on u.id=r.reviewer_id where"
                      + " r.observation_id=? order by r.version desc",
                  (rs, n) ->
                      Values.of(
                          "version",
                          rs.getInt(1),
                          "reason",
                          rs.getString(2),
                          "time",
                          rs.getTimestamp(3).toInstant(),
                          "snapshot",
                          Values.parse(rs.getString(4)),
                          "reviewer",
                          rs.getString(5)),
                  record.id));
      Item task = store.raw(record.taskId, "task");
      result.put(
          "canReturnObservation",
          (viewer.is("SUPER")
                  || viewer.is("MANAGER") && Objects.equals(viewer.unitId(), record.unitId))
              && "已提交".equals(record.state)
              && Set.of("待验收", "进行中", "需补正").contains(task.state)
              && Objects.equals(task.getDetails().id("planId"), record.getDetails().id("planId")));
    }
  }

  private void addProjectMembers(Item record, Values result) {
    long id = record.id;
    var team = store.mapper().projectRoster(id);
    result.put("members", team.members);
    result.put("memberIds", team.members.stream().map(member -> member.id).toList());
    var details = record.getDetails();
    details.put(
        "members", String.join("、", team.members.stream().map(member -> member.name).toList()));
    record.details(details);
  }

  private void addTaskPlan(Actor viewer, Item record, Values result) {
    long id = record.id;
    if (viewer.is("SUPER")
        || (viewer.is("MANAGER") && Objects.equals(record.unitId, viewer.unitId()))
        || (viewer.is("WORKER")
            && Objects.equals(record.assigneeId, viewer.id())
            && Objects.equals(record.unitId, viewer.unitId())))
      result.put("positions", reports.mapObservations(Values.of("taskId", id)));
    Long plan = record.getDetails().id("planId");
    if (plan != null)
      result.put(
          "points",
          store.mapper().list(viewer, Values.of("kind", "point", "parentId", plan), 150, 0));
  }

  private void addDiscussion(Actor viewer, Item record, Values result) {
    long id = record.id;
    String child =
        record.kind.equals("session")
            ? "message"
            : record.kind.equals("post") ? "comment" : "reply";
    var rows =
        new ArrayList<>(
            store.mapper().list(viewer, Values.of("kind", child, "parentId", id), 100, 0));
    Collections.reverse(rows);
    result.put("children", rows);
  }

  private void addPostReactions(Actor viewer, Item record, Values result) {
    long id = record.id;
    result.put(
        "likes",
        store
            .db()
            .queryForObject(
                "select count(*) from item where kind='like' and parent_id=? and not deleted",
                Integer.class,
                id));
    result.put(
        "liked",
        viewer.signedIn()
            ? store
                .db()
                .queryForList(
                    "select id from item where unique_key=?",
                    Long.class,
                    "like:" + viewer.id() + ":" + id)
            : List.of());
  }

  private void addVisibleHistory(Actor viewer, Item record, Values result) {
    long id = record.id;
    if (viewer.is("SUPER")
        || viewer.admin()
        || viewer.id() == record.ownerId
        || Objects.equals(viewer.id(), record.assigneeId)
        || viewer.is("MANAGER") && Objects.equals(viewer.unitId(), record.unitId))
      result.put(
          "history",
          store
              .db()
              .queryForList(
                  "select l.action_name,l.prev_state,case when l.action_name='create' and"
                      + " l.next_state='成功' then coalesce((select t.prev_state from audit_log t"
                      + " where t.object_id=l.object_id and t.object_type=l.object_type and"
                      + " t.id>l.id and t.prev_state is not null order by t.id limit 1),?) else"
                      + " l.next_state end"
                      + " next_state,l.note,l.created_at,u.name,l.login_role,l.acting_role from"
                      + " audit_log l left join app_user u on u.id=l.actor_id where l.object_id=?"
                      + " and l.object_type=? order by l.id",
                  record.state,
                  id,
                  record.kind));
  }
}
