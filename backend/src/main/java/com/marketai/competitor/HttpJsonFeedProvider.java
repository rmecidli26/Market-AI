package com.marketai.competitor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Generic JSON product-feed connector configured via COMPETITOR_FEEDS
 * ("Retailer|https://feed.example/prices.json|optionalToken", comma separated).
 * Expected body: [{"product_name","brand","barcode","price","currency","package_size","unit","url","checked_at"}]
 */
@Component
public class HttpJsonFeedProvider implements CompetitorPriceProvider {
    private static final Logger log = LoggerFactory.getLogger(HttpJsonFeedProvider.class);
    private final AppProperties props;
    private final ObjectMapper mapper;

    public HttpJsonFeedProvider(AppProperties props, ObjectMapper mapper) {
        this.props = props;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "http-json-feed";
    }

    private List<String[]> feeds() {
        String cfg = props.competitor() == null ? null : props.competitor().feeds();
        List<String[]> out = new ArrayList<>();
        if (cfg == null || cfg.isBlank()) return out;
        for (String f : cfg.split(",")) {
            String[] parts = f.strip().split("\\|");
            if (parts.length >= 2 && parts[1].startsWith("https://")) out.add(parts);
        }
        return out;
    }

    @Override
    public boolean isConfigured() {
        return !feeds().isEmpty();
    }

    @Override
    public List<Record> fetch() {
        List<Record> out = new ArrayList<>();
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(10_000);
        f.setReadTimeout(30_000);
        RestClient client = RestClient.builder().requestFactory(f).build();
        for (String[] feed : feeds()) {
            try {
                RestClient.RequestHeadersSpec<?> req = client.get().uri(feed[1]).header(HttpHeaders.USER_AGENT, "MarketAI-PriceFeed/1.0");
                if (feed.length > 2 && !feed[2].isBlank()) req = req.header(HttpHeaders.AUTHORIZATION, "Bearer " + feed[2]);
                JsonNode arr = mapper.readTree(req.retrieve().body(String.class));
                for (JsonNode n : arr) {
                    if (!n.path("price").isNumber() || n.path("product_name").asText("").isBlank()) continue;
                    out.add(new Record(feed[0].strip(), n.path("product_name").asText(),
                            n.path("brand").asText(null), n.path("barcode").asText(null),
                            n.path("price").decimalValue(), n.path("currency").asText("AZN"),
                            n.path("package_size").isNumber() ? n.path("package_size").decimalValue() : null,
                            n.path("unit").asText(null), n.path("url").asText(feed[1]),
                            n.hasNonNull("checked_at") ? Instant.parse(n.path("checked_at").asText()) : Instant.now()));
                }
            } catch (Exception e) {
                log.warn("Competitor feed {} failed: {}", feed[0], e.getMessage());
            }
        }
        return out;
    }

}
