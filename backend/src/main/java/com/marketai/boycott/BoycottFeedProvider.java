package com.marketai.boycott;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.Optional;

/**
 * A source of boycott entries in the Market AI feed format (see README). Implementations must use
 * published data files or APIs that the publisher permits automated access to - never scraping
 * pages against their terms of use.
 */
public interface BoycottFeedProvider {
    String id();

    boolean isConfigured();

    /** Returns the parsed feed document, or empty when the provider is unavailable. */
    Optional<JsonNode> fetch();
}
