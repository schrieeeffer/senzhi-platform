package cn.senzhi;

import cn.senzhi.ai.OllamaClient.Failure;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Forwards the authorized attachment to a developer-supplied classifier. */
@Service
final class RecognitionGateway {
  private final MediaService media;
  private final SpeciesNameResolver names;
  private final URI endpoint;
  private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  RecognitionGateway(MediaService media, SpeciesNameResolver names,
      @Value("${senzhi.ai.recognition-url}") String url) {
    this.media = media;
    this.names = names;
    endpoint = url.isBlank() ? null : URI.create(url);
  }

  boolean configured() { return endpoint != null; }

  Values predict(Actor actor, long asset, String category) {
    if (endpoint == null) throw new Failure("请先配置外部识别接口 SENZHI_RECOGNITION_URL");
    var file = media.open(actor, asset);
    try (var input = Objects.requireNonNull(file.getBody()).getInputStream()) {
      var data = Values.of("category", category, "mime", file.getHeaders().getContentType().toString(),
          "content", Base64.getEncoder().encodeToString(input.readAllBytes()));
      // 把 category、mime 和 Base64 文件内容交给配置的识别服务。
      // 返回的模型名和候选等结果经 Knowledge.identify 写入识别记录。
      var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(120))
          .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(data.json())).build();
      var response = client.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() != 200) throw new Failure("识别服务返回 HTTP " + response.statusCode());
      JsonNode result = Values.JSON.readTree(response.body());
      if (result == null || !result.path("model").isTextual() || result.path("model").asText().isBlank())
        throw new Failure("识别接口缺少模型名称");
      Values out = Values.of("mode", category, "source", result.path("model").asText(),
          "evidence", result.path("evidence").asText());
      var rows = new ArrayList<Values>();
      for (JsonNode row : result.path("candidates")) {
        String name = row.path("name").asText("").strip();
        double score = row.path("score").asDouble(-1);
        if (rows.size() >= 3 || name.isBlank() || !row.path("score").isNumber() || !(score >= 0 && score <= 1))
          throw new Failure("候选名称或置信度无效");
        rows.add(names.resolve(category.equals("植物识别") ? "植物" : "动物", name, row.path("latin").asText(""), score));
      }
      if (category.equals("动物个体比对")) {
        String individual = result.path("individual").asText("").strip();
        if (individual.isEmpty()) throw new Failure("接口未返回个体编号");
        out.put("individual", individual);
      } else if (!result.path("candidates").isArray()) throw new Failure("接口未返回候选列表");
      out.put("candidates", rows);
      return out;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new Failure("识别请求已中断");
    } catch (IOException e) {
      throw new Failure("无法读取附件或识别服务响应");
    }
  }
}
