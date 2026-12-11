package com.marketai.boycott;

import com.marketai.common.TextNormalizer;

import java.util.*;

/**
 * Pure, framework-free boycott matching logic (unit tested without Spring).
 *
 * <p>Matching uses, in order of confidence: GS1 barcode prefixes (only when an admin has added a
 * verified prefix), exact brand name / alternative names, corporate relationships (owned brands,
 * subsidiaries, franchisees), the brand's parent company, fuzzy brand similarity and finally the
 * product name. Low-confidence matches never restrict automatically: they become UNDER_REVIEW.
 */
public final class BoycottMatcher {

    public static final double CONFIDENT = 0.90;
    private static final Set<RelationshipType> INHERITING =
            EnumSet.of(RelationshipType.OWNED_BRAND, RelationshipType.SUBSIDIARY, RelationshipType.FRANCHISEE);

    public record Entry(long id, String name, BoycottCategory category, VerificationStatus status, boolean active,
                        List<String> aliases, Map<String, RelationshipType> relationships, List<String> barcodePrefixes) {
    }

    public record Policy(Set<BoycottCategory> restricted, double fuzzyThreshold) {
    }

    public record ProductFacts(String brand, String parentCompany, String productName, String barcode) {
    }

    public record Match(Entry entry, String matchType, double confidence, String matchedText) {
    }

    public record Result(BoycottStatus status, Match match, String reason) {
        public static final Result CLEAR = new Result(BoycottStatus.CLEAR, null, null);
    }

    private final List<Entry> entries;
    private final Policy policy;

    public BoycottMatcher(Collection<Entry> entries, Policy policy) {
        this.entries = entries.stream()
                .filter(e -> e.active() && e.status() != VerificationStatus.REJECTED)
                .toList();
        this.policy = policy;
    }

    public Result evaluate(ProductFacts p) {
        List<Match> matches = findMatches(p);
        Result best = Result.CLEAR;
        for (Match m : matches) {
            Result r = classify(m);
            if (r.status().severity() > best.status().severity()
                    || (r.status() == best.status() && best.match() != null && m.confidence() > best.match().confidence())) {
                best = r;
            }
        }
        return best;
    }

    Result classify(Match m) {
        Entry e = m.entry();
        boolean restrictedCategory = policy.restricted().contains(e.category());
        boolean entryUncertain = e.status() == VerificationStatus.PENDING_REVIEW || e.status() == VerificationStatus.DISPUTED;
        boolean matchUncertain = m.confidence() < CONFIDENT;
        String why = describe(m);
        if (!restrictedCategory) {
            return matchUncertain ? Result.CLEAR : new Result(BoycottStatus.FLAGGED, m, why);
        }
        if (entryUncertain || matchUncertain) {
            return new Result(BoycottStatus.UNDER_REVIEW, m, why);
        }
        return new Result(BoycottStatus.RESTRICTED, m, why);
    }

    private static String describe(Match m) {
        String base = switch (m.matchType()) {
            case "BARCODE_PREFIX" -> "Barcode prefix matches " + m.entry().name();
            case "BRAND_EXACT" -> "Brand matches " + m.entry().name();
            case "RELATIONSHIP" -> "'" + m.matchedText() + "' is owned by / linked to " + m.entry().name();
            case "PARENT_COMPANY" -> "Parent company matches " + m.entry().name();
            case "FUZZY_BRAND" -> String.format(Locale.ROOT, "Brand '%s' is similar (%.0f%%) to %s",
                    m.matchedText(), m.confidence() * 100, m.entry().name());
            case "PRODUCT_NAME" -> "Product name mentions '" + m.matchedText() + "' (" + m.entry().name() + ")";
            default -> "Matches " + m.entry().name();
        };
        return base + " [" + m.entry().category() + "]";
    }

    public List<Match> findMatches(ProductFacts p) {
        String brand = TextNormalizer.normalize(p.brand());
        String brandC = brand.replace(" ", "");
        String parent = TextNormalizer.normalize(p.parentCompany());
        String parentC = parent.replace(" ", "");
        String name = " " + TextNormalizer.normalize(p.productName()) + " ";
        String barcode = p.barcode() == null ? "" : p.barcode().replaceAll("\\D", "");
        List<Match> out = new ArrayList<>();

        for (Entry e : entries) {
            Set<String> names = new LinkedHashSet<>();
            names.add(TextNormalizer.normalize(e.name()));
            e.aliases().forEach(a -> names.add(TextNormalizer.normalize(a)));
            names.remove("");

            if (!barcode.isEmpty() && e.barcodePrefixes().stream().anyMatch(barcode::startsWith)) {
                out.add(new Match(e, "BARCODE_PREFIX", 0.99, barcode));
                continue;
            }
            if (!brand.isEmpty() && names.stream().anyMatch(n -> n.equals(brand) || n.replace(" ", "").equals(brandC))) {
                out.add(new Match(e, "BRAND_EXACT", 1.0, p.brand()));
                continue;
            }
            Optional<Map.Entry<String, RelationshipType>> rel = brand.isEmpty() ? Optional.empty()
                    : e.relationships().entrySet().stream()
                    .filter(r -> TextNormalizer.normalize(r.getKey()).replace(" ", "").equals(brandC))
                    .filter(r -> r.getValue() != RelationshipType.PARENT)
                    .findFirst();
            if (rel.isPresent()) {
                double conf = INHERITING.contains(rel.get().getValue()) ? 0.95 : 0.70; // shareholding -> review
                out.add(new Match(e, "RELATIONSHIP", conf, rel.get().getKey()));
                continue;
            }
            if (!parent.isEmpty() && names.stream().anyMatch(n -> n.replace(" ", "").equals(parentC))) {
                out.add(new Match(e, "PARENT_COMPANY", 0.95, p.parentCompany()));
                continue;
            }
            if (brandC.length() >= 4) {
                double bestSim = 0;
                String bestText = null;
                List<String> candidates = new ArrayList<>(names);
                e.relationships().forEach((k, v) -> {
                    if (v != RelationshipType.PARENT) candidates.add(TextNormalizer.normalize(k));
                });
                for (String c : candidates) {
                    String cc = c.replace(" ", "");
                    if (cc.length() < 4) continue;
                    double sim = similarity(brandC, cc);
                    if (sim > bestSim) {
                        bestSim = sim;
                        bestText = p.brand();
                    }
                }
                if (bestSim >= policy.fuzzyThreshold() && bestSim < 1.0) {
                    out.add(new Match(e, "FUZZY_BRAND", Math.min(bestSim, 0.89), bestText));
                    continue;
                }
            }
            // Product name contains a listed name as whole words (only for names >= 4 letters
            // to avoid false hits such as "hp" inside other words). Always sent to review.
            List<String> nameCandidates = new ArrayList<>(names);
            e.relationships().forEach((k, v) -> {
                if (INHERITING.contains(v)) nameCandidates.add(TextNormalizer.normalize(k));
            });
            for (String c : nameCandidates) {
                if (c.replace(" ", "").length() >= 4 && name.contains(" " + c + " ")
                        && !c.replace(" ", "").equals(brandC)) {
                    out.add(new Match(e, "PRODUCT_NAME", 0.75, c));
                    break;
                }
            }
        }
        return out;
    }

    /** Normalised Levenshtein similarity in [0, 1]. */
    public static double similarity(String a, String b) {
        if (a.equals(b)) return 1.0;
        int max = Math.max(a.length(), b.length());
        if (max == 0) return 1.0;
        return 1.0 - (double) levenshtein(a, b) / max;
    }

    static int levenshtein(String a, String b) {
        int[] prev = new int[b.length() + 1];
        int[] cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            int[] t = prev;
            prev = cur;
            cur = t;
        }
        return prev[b.length()];
    }
}
