package com.marketai.ml;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;

@Service
public class MlModelService {
    private final MlClient ml;
    private final MlModelRunRepository runs;

    public MlModelService(MlClient ml, MlModelRunRepository runs) {
        this.ml = ml;
        this.runs = runs;
    }

    /** Trains a model in the ML service and records the evaluation metrics in ml_model_runs. */
    @Transactional
    public JsonNode train() {
        JsonNode r = ml.train();
        if (r.path("trained").asBoolean(false)) record(r);
        return r;
    }

    void record(JsonNode r) {
        runs.deactivateAll();
        MlModelRun run = new MlModelRun();
        run.setModelVersion(r.path("version").asText());
        run.setBestModel(r.path("best_model").asText());
        run.setTrainRows(r.path("train_rows").asInt());
        run.setTestRows(r.path("test_rows").asInt());
        JsonNode m = r.path("metrics");
        run.setMae(m.path("mae").isNumber() ? BigDecimal.valueOf(m.path("mae").asDouble()) : null);
        run.setRmse(m.path("rmse").isNumber() ? BigDecimal.valueOf(m.path("rmse").asDouble()) : null);
        run.setMape(m.path("mape").isNumber() ? BigDecimal.valueOf(m.path("mape").asDouble()) : null);
        run.setMetricsJson(r.path("all_metrics").toString());
        run.setDataNote(r.path("data_note").asText(""));
        runs.save(run);
    }
}
