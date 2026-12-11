package com.marketai.ml;

import com.fasterxml.jackson.databind.JsonNode;
import com.marketai.audit.AuditService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ml")
@PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
public class MlController {
    private final MlClient ml;
    private final MlModelRunRepository runs;
    private final AuditService audit;
    private final MlModelService models;

    public MlController(MlClient ml, MlModelRunRepository runs, AuditService audit, MlModelService models) {
        this.ml = ml;
        this.runs = runs;
        this.audit = audit;
        this.models = models;
    }

    @GetMapping("/model")
    public Map<String, Object> model() {
        Map<String, Object> out = new LinkedHashMap<>();
        try {
            out.put("service", ml.modelInfo());
            out.put("reachable", true);
        } catch (Exception e) {
            out.put("reachable", false);
        }
        out.put("runs", runs.findAllByOrderByTrainedAtDesc());
        return out;
    }

    @PostMapping("/train")
    @PreAuthorize("hasRole('ADMIN')")
    public JsonNode train() {
        JsonNode r = models.train();
        audit.log("ML_MODEL_TRAINED", "ML_MODEL", r.path("version").asText(null), Map.of("trained", r.path("trained").asBoolean()));
        return r;
    }

    @GetMapping("/runs")
    public List<MlModelRun> history() {
        return runs.findAllByOrderByTrainedAtDesc();
    }
}
