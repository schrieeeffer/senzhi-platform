package cn.senzhi;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 调查底图、区域边界、采集成果和 CSV 导出。 */
@RestController
@RequestMapping("/api")
public class SurveyQueryController {
  private final Accounts accounts;
  private final Store store;
  private final Reports reports;

  SurveyQueryController(Accounts accounts, Store store, Reports reports) {
    this.accounts = accounts;
    this.store = store;
    this.reports = reports;
  }

  @GetMapping("/map/basemap")
  ResponseEntity<?> basemap(
      @org.springframework.beans.factory.annotation.Value("${SENZHI_BASEMAP_FILE:}") String file) {
    if (file.isBlank()) {
      file = "database/basemaps/course.json";
      if (!java.nio.file.Files.isReadable(java.nio.file.Path.of(file)))
        return ResponseEntity.ok(Map.of("features", List.of(), "attribution", ""));
    }
    Resource map = new org.springframework.core.io.FileSystemResource(file);
    if (!map.isReadable()) throw Problem.missing();
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(map);
  }

  @GetMapping("/map/regions")
  Object publicRegions() {
    Map<String, Integer> groups = new TreeMap<>();
    for (Item row : store.all(Actor.guest(), "observation")) {
      if (!row.publicView || !"已通过".equals(row.state) || row.taskId != null) continue;
      String place = row.getDetails().str("locationLabel");
      String label = place.contains("北京") ? "北京市" : "其他公开地区";
      groups.merge(label, 1, Integer::sum);
    }
    return groups.entrySet().stream()
        .map(
            e ->
                Values.of(
                    "label",
                    e.getKey(),
                    "count",
                    e.getValue(),
                    "xy",
                    "北京市".equals(e.getKey()) ? List.of(116.40, 39.91) : null))
        .toList();
  }

  @GetMapping("/areas/{id}/map")
  Object areaMap(@PathVariable long id, HttpServletRequest request) {
    return reports.areaMap(accounts.current(request), id);
  }

  @GetMapping("/field-results")
  Object results(HttpServletRequest request, @RequestParam Map<String, String> q) {
    return reports.fieldSummary(accounts.current(request), new Values(q));
  }

  @GetMapping("/export.csv")
  ResponseEntity<String> export(HttpServletRequest request, @RequestParam Map<String, String> q) {
    return ResponseEntity.ok()
        .header("Content-Disposition", "attachment; filename=senzhi-survey.csv")
        .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
        .body(reports.export(accounts.current(request), new Values(q)));
  }
}
