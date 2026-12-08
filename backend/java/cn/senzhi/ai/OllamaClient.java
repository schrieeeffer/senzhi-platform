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
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.HashSet;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Client for a user-configured Ollama-compatible inference endpoint. */
@Service
public class OllamaClient {
  private final URI base;
  private final URI textBase;
  private final VisionProvider cloudVision;
  private final ObjectMapper json;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
  private final Semaphore slots = new Semaphore(2, true);
  private final Duration timeout;
  public final String textModel;
  public final String visionModel;

  public OllamaClient(
      ObjectMapper json,
      @Value("${senzhi.ai.url}") String url,
      @Value("${senzhi.ai.text-url:}") String textUrl,
      @Value("${senzhi.ai.text}") String textModel,
      @Value("${senzhi.ai.vision}") String visionModel,
      @Value("${senzhi.ai.timeout-seconds}") long seconds,
      @Value("${SENZHI_MODEL_CONFIG:model-config}") Path configDir) {
    this.json = json;
    this.base = url.isBlank() ? null : URI.create(url);
    var textProfile = ModelProfile.read(json, configDir, "text.json");
    var visionProfile = ModelProfile.read(json, configDir, "vision.json");
    URI defaultText = textProfile == null ? base : URI.create("http://127.0.0.1:18701");
    this.textBase = textUrl.isBlank() ? defaultText : URI.create(textUrl);
    this.textModel = textProfile == null ? textModel : textProfile.model();
    this.visionModel = visionProfile == null ? visionModel : visionProfile.model();
    this.cloudVision = visionProfile == null ? null : new VisionProvider(json, visionProfile);
    this.timeout = Duration.ofSeconds(seconds);
  }

  public record Reply(
      String content,
      String model,
      long generatedTokens,
      long elapsedMillis,
      String device,
      double decodeTps,
      long promptTokens,
      long loadMs,
      int contextLimit) {
    public Map<String, Object> provenance() {
      return Map.of(
          "model",
          model,
          "generatedTokens",
          generatedTokens,
          "inferenceMs",
          elapsedMillis,
          "device",
          device,
          "decodeTps",
          decodeTps,
          "promptTokens",
          promptTokens,
          "loadMs",
          loadMs,
          "contextLimit",
          contextLimit);
    }
  }

  public static final class Failure extends RuntimeException {
    public Failure(String explanation) {
      super(explanation);
    }
  }

  public ArrayNode messages() {
    return json.createArrayNode();
  }

  public void message(ArrayNode messages, String role, String content, String image) {
    ObjectNode message = messages.addObject().put("role", role).put("content", content);
    if (image != null) message.putArray("images").add(image);
  }

  public Reply completeText(ArrayNode messages, JsonNode format, int budget) {
    return complete(textBase, textModel, messages, format, budget, null);
  }

  public Reply completeVision(ArrayNode messages, JsonNode format, int budget) {
    return complete(base, visionModel, messages, format, budget, cloudVision);
  }

  private Reply complete(URI endpoint, String model, ArrayNode messages, JsonNode format, int budget,
      VisionProvider photoProvider) {
    if ((endpoint == null && photoProvider == null) || model.isBlank()) throw new Failure("请先配置模型地址与模型名称");
    boolean acquired = false;
    try {
      acquired = slots.tryAcquire(2, TimeUnit.SECONDS);
      if (!acquired) throw new Failure("模型正忙，请稍后重试");
      // 配置视觉供应商时，带图消息交 VisionProvider.complete 按 vision 配置发送。
      // 其余请求继续走下方的兼容接口。
      if (photoProvider != null) return photoProvider.complete(http, timeout, messages, format, budget);
      ObjectNode body = json.createObjectNode().put("model", model).put("stream", false);
      body.set("messages", messages);
      if (model.equals(textModel)) body.put("think", false);
      if (format != null) body.set("format", format);
      body.putObject("options")
          .put("num_ctx", contextWindow(messages, budget))
          .put("num_thread", 8)
          .put("num_predict", budget)
          .put("temperature", format == null ? 0.2 : 0.0);
      HttpResponse<String> response = infer(endpoint, body);
      if (response.statusCode() == 404) throw new Failure("模型尚未安装：" + model);
      if (response.statusCode() != 200) throw new Failure("模型 " + model + " 未能完成推理，请稍后重试");
      JsonNode result = json.readTree(response.body());
      String content =
          result
              .path("message")
              .path("content")
              .asText("")
              .replaceAll("(?s)<think>.*?</think>", "")
              .strip();
      String actual = result.path("model").asText("");
      if (!result.path("done").asBoolean() || !model.equals(actual) || content.isEmpty())
        throw new Failure("模型没有返回完整结果");
      return new Reply(
          content,
          actual,
          result.path("eval_count").asLong(),
          result.path("total_duration").asLong() / 1_000_000,
          device(endpoint, actual),
          tokensPerSecond(result),
          result.path("prompt_eval_count").asLong(),
          result.path("load_duration").asLong() / 1_000_000,
          body.path("options").path("num_ctx").asInt());
    } catch (java.net.http.HttpTimeoutException ex) {
      throw new Failure("等待模型响应超时，请稍后重试");
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
      throw new Failure("模型请求已中断");
    } catch (IOException ex) {
      throw new Failure("暂时无法连接模型服务");
    } finally {
      if (acquired) slots.release();
    }
  }

  // Include image patches and the output reservation. Longer turns can outgrow the normal 4K
  // window.
  private static int contextWindow(ArrayNode messages, int outputBudget) {
    return estimatedTokens(messages, outputBudget) > 3900 ? 8192 : 4096;
  }

  public static boolean fitsMaxContext(ArrayNode messages, int outputBudget) {
    return estimatedTokens(messages, outputBudget) <= 8000;
  }

  private static long estimatedTokens(ArrayNode messages, int outputBudget) {
    long estimate = outputBudget + 100;
    for (JsonNode m : messages) {
      String text = m.path("content").asText("");
      long ascii = text.codePoints().filter(c -> c < 128).count();
      long rest = text.codePointCount(0, text.length()) - ascii;
      estimate += 12 + (ascii + 2) / 3 + rest * 2 + 1152L * m.path("images").size();
    }
    return estimate;
  }

  private static double tokensPerSecond(JsonNode response) {
    long nanos = response.path("eval_duration").asLong();
    return nanos > 0 ? Math.round(response.path("eval_count").asLong() * 1e10 / nanos) / 10.0 : 0;
  }

  private HttpResponse<String> infer(URI endpoint, ObjectNode body)
      throws IOException, InterruptedException {
    var request =
        // 把模型名、messages、格式和生成选项交给所配的推理端。
        // 文字端指向项目 FastAPI 时由 text_chat.py 的 chat 接收。返回的内容解析成 Reply。
        HttpRequest.newBuilder(endpoint.resolve("/api/chat"))
            .timeout(timeout)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
            .build();
    return http.send(request, HttpResponse.BodyHandlers.ofString());
  }

  private JsonNode inspect(URI endpoint, String path) throws IOException, InterruptedException {
    var req =
        HttpRequest.newBuilder(endpoint.resolve(path)).timeout(Duration.ofSeconds(3)).GET().build();
    var res = http.send(req, HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) throw new IOException("inference status unavailable");
    return json.readTree(res.body()).path("models");
  }

  private String device(URI endpoint, String model) {
    try {
      // 兼容推理端返回各模型的显存与大小。文字 FastAPI 对应 text_chat.py 的 devices，云端配置返回空模型列表。
      for (JsonNode item : inspect(endpoint, "/api/ps"))
        if (model.equals(item.path("name").asText()) && item.has("size_vram")) {
          long vram = item.path("size_vram").asLong(), size = item.path("size").asLong();
          if (vram == 0) return "CPU";
          return size > 0 && vram >= size ? "GPU" : "GPU + CPU";
        }
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
    } catch (IOException ignored) {
    }
    return "未报告";
  }

  private Set<String> modelNames(URI endpoint) {
    var names = new HashSet<String>();
    try {
      // 从推理端取可用模型名。文字 FastAPI 对应 text_chat.py 的 models。
      // status 据此提供网页选择框所需的可用状态。
      if (endpoint != null) for (JsonNode item : inspect(endpoint, "/api/tags")) {
        String name = item.path("name").asText();
        if (!name.isBlank()) names.add(name);
      }
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
    } catch (IOException ignored) {
    }
    return names;
  }

  public Map<String, Object> status() {
    var result = new LinkedHashMap<String, Object>();
    result.put("text", textModel);
    result.put("vision", visionModel);
    var textNames = modelNames(textBase);
    result.put("textAvailable", textNames.contains(textModel));
    result.put("visionAvailable", cloudVision != null ||
        (Objects.equals(base, textBase) ? textNames : modelNames(base)).contains(visionModel));
    return result;
  }
}
