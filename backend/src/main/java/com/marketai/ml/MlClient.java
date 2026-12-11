package com.marketai.ml;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.common.ApiException;
import com.marketai.config.AppProperties;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/** HTTP client for the Python ML microservice (internal network only, shared-key authenticated). */
@Component
public class MlClient {
    private final RestClient client;
    private final ObjectMapper mapper;

    public MlClient(AppProperties props, ObjectMapper mapper) {
        this.mapper = mapper;
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(5_000);
        f.setReadTimeout(props.ml().timeoutSeconds() * 1000);
        RestClient.Builder b = RestClient.builder().baseUrl(props.ml().baseUrl()).requestFactory(f);
        String key = props.ml().internalApiKey();
        if (key != null && !key.isBlank()) b.defaultHeader("X-Internal-Key", key);
        this.client = b.build();
    }

    private <T> T call(Supplier<T> s) {
        try {
            return s.get();
        } catch (HttpClientErrorException e) {
            String code = "ML_BAD_REQUEST";
            try {
                JsonNode body = mapper.readTree(e.getResponseBodyAsString());
                if (body.path("detail").isTextual()) code = body.path("detail").asText();
            } catch (Exception ignored) {
                // keep default code
            }
            throw ApiException.badRequest(code, "The ML service rejected the request: " + code);
        } catch (ResourceAccessException | RestClientResponseException e) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ML_UNAVAILABLE",
                    "The ML service is not reachable. Start the ml-service container and retry.");
        }
    }

    public JsonNode health() {
        return call(() -> client.get().uri("/health").retrieve().body(JsonNode.class));
    }

    public JsonNode modelInfo() {
        return call(() -> client.get().uri("/model").retrieve().body(JsonNode.class));
    }

    public JsonNode train() {
        return call(() -> client.post().uri("/train").retrieve().body(JsonNode.class));
    }

    public JsonNode scenarios(List<Map<String, Object>> items) {
        return call(() -> client.post().uri("/scenarios").contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("items", items)).retrieve().body(JsonNode.class));
    }

    public JsonNode predict(List<Map<String, Object>> products) {
        return call(() -> client.post().uri("/predict").contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("products", products)).retrieve().body(JsonNode.class));
    }

    public JsonNode parseExcel(String kind, byte[] content, String filename) {
        var parts = new LinkedMultiValueMap<String, Object>();
        parts.add("file", new ByteArrayResource(content) {
            @Override
            public String getFilename() {
                return filename == null || filename.isBlank() ? "upload.xlsx" : filename;
            }
        });
        return call(() -> client.post().uri("/excel/{kind}/parse", kind).contentType(MediaType.MULTIPART_FORM_DATA)
                .body(parts).retrieve().body(JsonNode.class));
    }

    public byte[] template(String kind) {
        return call(() -> client.get().uri("/excel/templates/{kind}", kind).retrieve().body(byte[].class));
    }

    public byte[] export(Map<String, Object> request) {
        return call(() -> client.post().uri("/excel/export").contentType(MediaType.APPLICATION_JSON)
                .body(request).retrieve().body(byte[].class));
    }
}
