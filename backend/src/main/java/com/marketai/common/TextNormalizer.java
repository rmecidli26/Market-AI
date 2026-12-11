package com.marketai.common;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Text normaliser used for matching (boycott brands, duplicate detection, search).
 * MUST stay identical to market_normalize() in SQL and app/normalize.py in the ML service.
 */
public final class TextNormalizer {
    private static final String SRC = "ÜüÖöÇçŞşĞğİıƏəÉéÈèÊêËëÂâÄäÀàÁáÃãÎîÏïÍíÌìÔôÓóÒòÕõÛûÚúÙùÑñ";
    private static final String DST = "UuOoCcSsGgIiEeEeEeEeEeAaAaAaAaAaIiIiIiIiOoOoOoOoUuUuUuNn";
    private static final Pattern APOSTROPHES = Pattern.compile("['’`´]");
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9]+");

    private TextNormalizer() {
    }

    public static String normalize(String input) {
        if (input == null || input.isBlank()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(input.length());
        for (char c : input.toCharArray()) {
            int i = SRC.indexOf(c);
            sb.append(i >= 0 ? DST.charAt(i) : c);
        }
        String s = sb.toString().toLowerCase(Locale.ROOT);
        s = APOSTROPHES.matcher(s).replaceAll("");
        s = NON_ALNUM.matcher(s).replaceAll(" ");
        return s.strip();
    }

    /** Normalised form without spaces ("coca cola" -> "cocacola"). */
    public static String compact(String input) {
        return normalize(input).replace(" ", "");
    }

    /** Trim and collapse whitespace for display names. */
    public static String cleanDisplay(String input) {
        return input == null ? null : input.strip().replaceAll("\\s+", " ");
    }
}
