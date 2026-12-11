package com.marketai.boycott;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.Optional;

/**
 * Optional remote feed (BOYCOTT_FEED_URL) - e.g. a JSON file your organisation maintains, or an
 * official API from a boycott organisation that offers one. Disabled unless configured.
 */
@Component
public class RemoteJsonFeedProvider implements BoycottFeedProvider {
    private static final Logger log = LoggerFactory.getLogger(RemoteJsonFeedProvider.class);
    private final AppProperties props;
    private final ObjectMapper mapper;

    public RemoteJsonFeedProvider(AppProperties props, ObjectMapper mapper) {
        this.props = props;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "remote-json";
    }

    @Override
    public boolean isConfigured() {
        String url = props.boycott() == null ? null : props.boycott().feedUrl();
        return url != null && url.startsWith("https://");
    }

    @Override
    public Optional<JsonNode> fetch() {
        if (!isConfigured()) return Optional.empty();
        try {
            SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
            f.setConnectTimeout(10_000);
            f.setReadTimeout(30_000);
            RestClient.RequestHeadersSpec<?> req = RestClient.builder().requestFactory(f).build()
                    .get().uri(props.boycott().feedUrl())
                    .header(HttpHeaders.USER_AGENT, "MarketAI-BoycottFeed/1.0");
            String token = props.boycott().feedToken();
            if (token != null && !token.isBlank()) req = req.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
            String body = req.retrieve().body(String.class);
            return Optional.ofNullable(body == null ? null : mapper.readTree(body));
        } catch (Exception e) {
            log.warn("Boycott feed unavailable: {}", e.getMessage());
            return Optional.empty();
        }
    }
}
