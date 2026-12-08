package cn.senzhi.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/** 将平台的 JPEG 像素、文字提示和输出格式送到照片识别配置中选中的接口。 */
final class VisionProvider {
  private final ObjectMapper json;
  private final ModelProfile profile;

  VisionProvider(ObjectMapper json, ModelProfile profile) {
    this.json = json;
    this.profile = profile;
  }

  OllamaClient.Reply complete(HttpClient http, Duration timeout, ArrayNode messages, JsonNode schema,
                              int budget) throws IOException, InterruptedException {
    URI uri = URI.create(profile.url());
    String host = uri.getHost();
    boolean loopback = "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "[::1]".equals(host);
    if (host == null || !("https".equalsIgnoreCase(uri.getScheme())
        || loopback && "http".equalsIgnoreCase(uri.getScheme())))
      throw new OllamaClient.Failure("识图接口请填写 HTTPS 或本机回环 HTTP 地址");
    var request = HttpRequest.newBuilder(uri).timeout(timeout).header("Content-Type", "application/json");
    String protocol = profile.protocol();
    if (protocol.equals("anthropic-messages")) request.header("anthropic-version", "2023-06-01");
    if (!profile.key().isBlank()) {
      switch (protocol) {
        case "anthropic-messages" -> request.header("x-api-key", profile.key());
        case "gemini" -> request.header("x-goog-api-key", profile.key());
        default -> request.header("Authorization", "Bearer " + profile.key());
      }
    }
    profile.config().path("headers").fields().forEachRemaining(e -> request.setHeader(e.getKey(), e.getValue().asText()));
    var body = payload(messages, schema, budget);
    profile.config().path("options").fields().forEachRemaining(e -> body.set(e.getKey(), e.getValue()));
    long start = System.nanoTime();
    // 识图服务的目标地址与协议来自 vision 配置。这里发送含图片的供应商请求，解析出的回复交回 OllamaClient，
    // 再由识别或问答流程使用。
    var res = http.send(request.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),
        HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() / 100 != 2) throw new OllamaClient.Failure("识图供应商返回 HTTP " + res.statusCode());
    JsonNode result = json.readTree(res.body());
    if (result == null) throw new OllamaClient.Failure("识图服务返回空响应");
    String answer = switch (protocol) {
      case "chat-completions" -> result.at("/choices/0/message/content").asText("");
      case "ollama" -> result.path("done").asBoolean() ? result.at("/message/content").asText("") : "";
      case "anthropic-messages" -> textParts(result.path("content"), false);
      case "gemini" -> textParts(result.at("/candidates/0/content/parts"), true);
      case "responses" -> {
        var text = new StringBuilder();
        for (var item : result.path("output")) {
          if (!"message".equals(item.path("type").asText())) continue;
          for (var part : item.path("content"))
            if ("output_text".equals(part.path("type").asText())) text.append(part.path("text").asText(""));
        }
        yield text.toString();
      }
      case "custom-json" -> {
        JsonNode value = result.at(profile.config().get("resultPath").asText());
        yield value.isContainerNode() ? value.toString() : value.asText("");
      }
      default -> throw new OllamaClient.Failure("未知的识图协议");
    };
    if (answer.isBlank()) throw new OllamaClient.Failure("识图服务未返回结果，请检查模型能力和返回字段");
    long outputs = switch (protocol) {
      case "gemini" -> result.at("/usageMetadata/candidatesTokenCount").asLong();
      case "anthropic-messages", "responses" -> result.at("/usage/output_tokens").asLong();
      case "ollama" -> result.path("eval_count").asLong();
      default -> result.at("/usage/completion_tokens").asLong();
    };
    return new OllamaClient.Reply(answer, profile.model(), outputs,
        (System.nanoTime()-start)/1_000_000, "未报告", 0, 0, 0, 0);
  }

  private String textParts(JsonNode parts, boolean gemini) {
    var answer = new StringBuilder();
    for (var part : parts) {
      if (gemini ? !part.path("thought").asBoolean() : part.path("type").asText().equals("text"))
        answer.append(part.path("text").asText(""));
    }
    return answer.toString();
  }

  private ObjectNode payload(ArrayNode turns, JsonNode schema, int budget) {
    String protocol = profile.protocol();
    var body = json.createObjectNode().put("model", profile.model());
    if (protocol.equals("ollama")) {
      body.put("stream", false).set("messages", turns);
      body.putObject("options").put("num_predict", budget);
      if (schema != null) body.set("format", schema);
      return body;
    }
    var messages = json.createArrayNode();
    var system = new StringBuilder();
    for (JsonNode turn : turns) {
      String role = turn.path("role").asText();
      String text = turn.path("content").asText();
      if (role.equals("system")) {
        system.append(text).append('\n');
        continue;
      }
      var item = messages.addObject();
      boolean gemini = protocol.equals("gemini");
      item.put("role", gemini && role.equals("assistant") ? "model" : role);
      var parts = item.putArray(gemini ? "parts" : "content");
      for (JsonNode image : turn.path("images")) {
        String pixels = image.asText();
        if (gemini) parts.addObject().putObject("inlineData").put("mimeType", "image/jpeg").put("data", pixels);
        else if (protocol.equals("responses"))
          parts.addObject().put("type", "input_image").put("image_url", "data:image/jpeg;base64," + pixels);
        else if (protocol.equals("anthropic-messages"))
          parts.addObject().put("type", "image").putObject("source")
              .put("type", "base64").put("media_type", "image/jpeg").put("data", pixels);
        else parts.addObject().put("type", "image_url").putObject("image_url").put("url", "data:image/jpeg;base64," + pixels);
      }
      var block = parts.addObject().put("text", text);
      if (protocol.equals("responses")) block.put("type", role.equals("assistant") ? "output_text" : "input_text");
      else if (!gemini) block.put("type", "text");
    }
    if (schema != null) system.append("仅输出符合以下结构的 JSON 对象：").append(schema);
    switch (protocol) {
      case "responses" -> {
        body.set("input", messages);
        body.put("max_output_tokens", budget);
        if (!system.isEmpty()) body.put("instructions", system.toString());
        if (schema != null) body.putObject("text").putObject("format").put("type", "json_object");
      }
      case "gemini" -> {
        body.remove("model"); // generateContent 的模型名在请求地址中。
        body.set("contents", messages);
        var generation = body.putObject("generationConfig").put("maxOutputTokens", budget);
        if (schema != null) generation.put("responseMimeType", "application/json");
        if (!system.isEmpty()) body.putObject("systemInstruction").putArray("parts").addObject().put("text", system.toString());
      }
      case "anthropic-messages" -> {
        body.put("max_tokens", budget).set("messages", messages);
        if (!system.isEmpty()) body.put("system", system.toString());
      }
      case "chat-completions", "custom-json" -> {
        if (!system.isEmpty()) messages.insertObject(0).put("role", "system").put("content", system.toString());
        body.put("max_tokens", budget).set("messages", messages);
        if (schema != null) body.putObject("response_format").put("type", "json_object");
        if (protocol.equals("custom-json")) {
          JsonNode template = profile.config().path("body");
          if (!template.isObject() || !profile.config().path("resultPath").asText("").startsWith("/"))
            throw new OllamaClient.Failure("自定义识图接口需要填写 body 和 resultPath");
          JsonNode last = turns.path(turns.size()-1);
          return (ObjectNode) render(template, Map.of("$model", body.get("model"), "$messages", messages,
              "$prompt", last.path("content"), "$image", last.at("/images/0"),
              "$maxTokens", body.get("max_tokens"), "$schema", schema == null ? json.nullNode() : schema));
        }
      }
      default -> throw new OllamaClient.Failure("不支持该识图协议，请检查 vision.json");
    }
    return body;
  }

  private JsonNode render(JsonNode node, Map<String, JsonNode> values) {
    if (node.isTextual()) return values.getOrDefault(node.textValue(), node);
    if (node.isArray()) {
      var out = json.createArrayNode();
      node.forEach(v -> out.add(render(v, values)));
      return out;
    }
    if (node.isObject()) {
      var out = json.createObjectNode();
      node.fields().forEachRemaining(e -> out.set(e.getKey(), render(e.getValue(), values)));
      return out;
    }
    return node;
  }
}
