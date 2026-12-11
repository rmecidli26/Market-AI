package com.marketai.boycott;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.util.Optional;

/** The curated, source-cited list shipped with the application (same research as the seed migration). */
@Component
public class BundledCuratedFeedProvider implements BoycottFeedProvider {
    private final ObjectMapper mapper;

    public BundledCuratedFeedProvider(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "bundled-curated";
    }

    @Override
    public boolean isConfigured() {
        return new ClassPathResource("boycott/curated-feed.json").exists();
    }

    @Override
    public Optional<JsonNode> fetch() {
        try (InputStream in = new ClassPathResource("boycott/curated-feed.json").getInputStream()) {
            return Optional.of(mapper.readTree(in));
        } catch (IOException e) {
            return Optional.empty();
        }
    }
}
