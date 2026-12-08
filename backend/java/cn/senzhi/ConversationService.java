package cn.senzhi;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Inference runs outside the short transaction that commits the two messages. */
@Service
class ConversationService {
  private final Store store;
  private final CatalogAgent agent;
  private final ChatMemory memory;
  private final ConversationRecall recall;
  private final LocalGeneration generator;
  private final VisualRecognition vision;
  private final RecognitionGateway specimens;
  private final TransactionTemplate transactions;

  ConversationService(
      Store store,
      CatalogAgent agent,
      ChatMemory memory,
      ConversationRecall recall,
      LocalGeneration generator,
      VisualRecognition vision,
      RecognitionGateway specimens,
      TransactionTemplate transactions) {
    this.store = store;
    this.agent = agent;
    this.memory = memory;
    this.recall = recall;
    this.generator = generator;
    this.vision = vision;
    this.specimens = specimens;
    this.transactions = transactions;
  }

  Item ask(Actor actor, Values input) {
    String question = input.need("question", 2200);
    Long sessionId = input.id("sessionId"), assetId = input.id("assetId");
    boolean retrieve = !input.containsKey("retrieve") || input.flag("retrieve");
    boolean generate = !input.containsKey("generate") || input.flag("generate");
    Problem.check(retrieve || generate, "关闭知识检索时请选择本地生成模型");
    var context = memory.read(actor, sessionId, generate);
    Long uploaded = assetId;
    boolean asksForPhoto =
        assetId == null && question.matches("(?s).*(刚才的图|上一张|上张图|之前的照片|刚才的照片|上次的照片|那张照片|上面那张图).*");
    if (asksForPhoto && sessionId != null && context.last() != null)
      assetId = memory.previousPhoto(sessionId, context.last());
    boolean previousPhoto = asksForPhoto && assetId != null;
    String pixels = null, visual = "";
    Values questionMeta = new Values();
    if (previousPhoto) questionMeta.put("reusedPhotoId", assetId);
    if (assetId != null) {
      pixels = vision.pixels(actor, assetId);
      String group = "植物".equals(input.str("imageGroup")) ? "植物识别" : "动物识别";
      if (!generate) {
        Values pred = specimens.predict(actor, assetId, group);
        var rows = (List<?>) pred.get("candidates");
        if (!rows.isEmpty()) visual = ((Values) rows.get(0)).str("name");
        questionMeta.put("mode", pred.str("mode"));
      } else questionMeta.put("mode", "图文问答");
    }
    var plan =
        // 把问题、图像线索、会话上下文和检索/生成选项交给问答代理。得到的回答与来源随后写入 message，
        // chat.js 按会话编号读取。
        agent.run(actor, question, visual, sessionId, context, retrieve, generate, assetId == null);
    if (retrieve
        && generate
        && pixels != null
        && plan.sources().isEmpty()
        && question.matches("(?s).*(物种|识别|生境|栖息|这[是只株棵种]|什么[鸟树花动物植物]).*")) {
      var prediction =
          vision.recognize(
              switch (input.str("imageGroup")) {
                case "植物" -> "植物识别";
                case "动物" -> "动物识别";
                default -> "动植物识别";
              },
              pixels);
      var rows = (List<?>) prediction.get("candidates");
      if (!rows.isEmpty()) {
        var top = (Values) rows.get(0);
        if (top.id("id") != null) {
          visual = store.raw(top.requireId("id"), "species").title;
          plan = agent.run(actor, question, visual, sessionId, context, true, false, false);
        }
      }
    }
    if (!visual.isEmpty()) questionMeta.put("visualCandidate", visual);
    KnowledgeSearch.Result facts =
        plan.sources().isEmpty() ? KnowledgeSearch.Result.empty() : plan.sources().get(0);
    Item source = facts.entry();
    Values meta =
        Values.of(
            "mode",
            facts.method(),
            "referenceId",
            source == null ? null : source.id,
            "referenceTitle",
            source == null ? "" : source.title,
            "question",
            question);
    var steps = new ArrayList<>(plan.steps());
    if (pixels != null) steps.add(previousPhoto ? "读取同一会话的上一张照片" : "读取本轮照片");
    if (context.updated()) steps.add("压缩较早对话");
    meta.put("references", plan.references());
    meta.put("summaryMessages", context.covered());
    meta.put("recentMessages", context.recent().size());
    if (!plan.planner().isBlank()) meta.put("planner", plan.planner());
    String clarification =
        asksForPhoto && !previousPhoto ? "当前会话中找不到你说的那张照片，请上传后再问。" : plan.clarification();
    String response = facts.body();
    if (plan.sources().size() > 1)
      response =
          String.join("\n\n", plan.sources().stream().map(KnowledgeSearch.Result::body).toList());
    meta.put("pendingSummaryMessages", context.pending());
    if (!clarification.isBlank()) {
      response = clarification;
      meta.put("mode", "请求补充上下文");
      steps.add("请用户补充指代对象");
    } else if (generate) {
      var passages = recall.find(actor, sessionId, context.last(), question);
      if (!passages.isEmpty()) steps.add("回查本会话的用户原文");
      var generation =
          generator.answer(question, plan.sources(), retrieve, context, passages, pixels);
      var reply = generation.reply();
      meta.put("recentMessages", generation.recentUsed());
      meta.put("recalledMessages", passages.size());
      response = reply.content();
      steps.add("生成回答");
      meta.putAll(reply.provenance());
      String method = pixels != null ? "图文生成" : source != null ? "本地检索增强生成" : "本地模型生成";
      meta.put("mode", method + " · " + reply.model());
    } else if (!visual.isBlank() && response != null)
      response = "照片近邻候选为" + visual + "，仅供比对。" + response;
    String answer = response == null ? "现有图鉴和指南还没有对应条目。可以补充物种名或观察背景，再查图鉴或转请专家。" : response;
    meta.put("agentSteps", steps);
    return transactions.execute(
        tx -> {
          Item session;
          if (sessionId == null)
            session =
                store.create(
                    store.row(
                        actor,
                        "session",
                        question.substring(0, Math.min(70, question.length())),
                        "进行中"));
          else {
            session = store.locked(sessionId);
            if (!Objects.equals(session.ownerId, actor.id())) throw Problem.forbidden();
            String title = question.substring(0, Math.min(70, question.length()));
            session.title = title;
            memory.commit(session, context);
          }
          Item user = store.row(actor, "message", "提问", "已保存");
          user.parentId = session.id;
          user.category = "用户";
          user.body = question;
          user.assetId = uploaded;
          user.details(questionMeta);
          store.create(user);
          Item assistant = store.row(actor, "message", "知道的回答", "已保存");
          assistant.parentId = session.id;
          assistant.category = "回答";
          assistant.body = answer;
          assistant.details(meta);
          store.create(assistant);
          DomainLinks.reference(store, assistant);
          return assistant;
        });
  }
}
