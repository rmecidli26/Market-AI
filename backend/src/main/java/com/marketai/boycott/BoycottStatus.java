package com.marketai.boycott;

/** Product-level result of boycott matching. */
public enum BoycottStatus {
    /** No match. */
    CLEAR,
    /** Matches an entry whose category is not configured as restricted (informational). */
    FLAGGED,
    /** Uncertain match or entry pending review - sent to administrators. */
    UNDER_REVIEW,
    /** Matches a verified, active entry in a restricted category: pricing restricted. */
    RESTRICTED;

    public int severity() {
        return switch (this) {
            case CLEAR -> 0;
            case FLAGGED -> 1;
            case UNDER_REVIEW -> 2;
            case RESTRICTED -> 3;
        };
    }
}
