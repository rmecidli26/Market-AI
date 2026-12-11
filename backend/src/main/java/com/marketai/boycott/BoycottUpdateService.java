package com.marketai.boycott;

import com.fasterxml.jackson.databind.JsonNode;
import com.marketai.audit.AuditService;
import com.marketai.common.TextNormalizer;
import com.marketai.notification.Notification;
import com.marketai.notification.NotificationService;
import com.marketai.user.RoleName;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;

/**
 * Refreshes the boycott database from configured feed providers. New entries are added as
 * PENDING_REVIEW (affected products become UNDER_REVIEW); differences to existing entries are
 * reported to administrators instead of silently overwriting reviewed data.
 */
@Service
public class BoycottUpdateService {
    private final List<BoycottFeedProvider> providers;
    private final BoycottBrandRepository brands;
    private final BoycottSourceRepository sources;
    private final BoycottMatchingService matching;
    private final NotificationService notifications;
    private final AuditService audit;

    public BoycottUpdateService(List<BoycottFeedProvider> providers, BoycottBrandRepository brands,
                                BoycottSourceRepository sources, BoycottMatchingService matching,
                                NotificationService notifications, AuditService audit) {
        this.providers = providers;
        this.brands = brands;
        this.sources = sources;
        this.matching = matching;
        this.notifications = notifications;
        this.audit = audit;
    }

    public record ProviderResult(String provider, boolean available, int added, int unchanged, List<String> changed,
                                 List<String> invalid) {
    }

    public List<Map<String, Object>> providerStatus() {
        return providers.stream().map(p -> Map.<String, Object>of("id", p.id(), "configured", p.isConfigured())).toList();
    }

    @Transactional
    public List<ProviderResult> refresh() {
        List<ProviderResult> results = new ArrayList<>();
        int totalAdded = 0;
        List<String> allChanged = new ArrayList<>();
        for (BoycottFeedProvider provider : providers) {
            if (!provider.isConfigured()) {
                results.add(new ProviderResult(provider.id(), false, 0, 0, List.of(), List.of()));
                continue;
            }
            Optional<JsonNode> doc = provider.fetch();
            if (doc.isEmpty() || !doc.get().path("entries").isArray()) {
                results.add(new ProviderResult(provider.id(), false, 0, 0, List.of(), List.of()));
                continue;
            }
            int added = 0, unchanged = 0;
            List<String> changed = new ArrayList<>(), invalid = new ArrayList<>();
            for (JsonNode e : doc.get().path("entries")) {
                String name = e.path("brand_name").asText("").strip();
                String norm = TextNormalizer.normalize(name);
                BoycottCategory category;
                try {
                    category = BoycottCategory.valueOf(e.path("category").asText());
                } catch (IllegalArgumentException ex) {
                    invalid.add(name.isEmpty() ? "?" : name);
                    continue;
                }
                JsonNode src = e.path("source");
                String url = src.path("url").asText("");
                if (norm.isEmpty() || !url.matches("^https?://.+") || e.path("reason").asText("").isBlank()) {
                    invalid.add(name.isEmpty() ? "?" : name); // every entry must cite a source and a reason
                    continue;
                }
                Optional<BoycottBrand> existing = brands.findByNormalizedName(norm);
                if (existing.isPresent()) {
                    BoycottBrand b = existing.get();
                    if (b.getCategory() != category) changed.add(b.getBrandName() + ": " + b.getCategory() + " -> " + category);
                    else unchanged++;
                    continue;
                }
                BoycottBrand b = new BoycottBrand();
                b.setBrandName(name);
                b.setNormalizedName(norm);
                b.setParentCompany(e.path("parent_company").isTextual() ? e.path("parent_company").asText() : null);
                b.setCategory(category);
                b.setReason(e.path("reason").asText());
                b.setEvidenceNote(e.path("evidence_note").isTextual() ? e.path("evidence_note").asText() : null);
                b.setVerificationStatus(VerificationStatus.PENDING_REVIEW);
                b.setOrigin("FEED");
                BoycottSource s = sources.findByUrl(url).orElseGet(() -> {
                    BoycottSource ns = new BoycottSource();
                    ns.setUrl(url);
                    ns.setTitle(src.path("title").asText(url));
                    ns.setPublisher(src.path("publisher").asText("Unknown"));
                    try {
                        ns.setSourceType(SourceType.valueOf(src.path("source_type").asText("OTHER")));
                    } catch (IllegalArgumentException ex) {
                        ns.setSourceType(SourceType.OTHER);
                    }
                    ns.setAccessedDate(LocalDate.now());
                    return sources.save(ns);
                });
                b.setPrimarySource(s);
                b.getSources().add(s);
                for (JsonNode a : e.path("aliases")) {
                    String na = TextNormalizer.normalize(a.asText());
                    if (na.isEmpty() || na.equals(norm)) continue;
                    BoycottAlias alias = new BoycottAlias();
                    alias.setBrand(b);
                    alias.setAlias(a.asText());
                    alias.setNormalizedAlias(na);
                    b.getAliases().add(alias);
                }
                for (JsonNode r : e.path("relationships")) {
                    try {
                        BoycottRelationship rel = new BoycottRelationship();
                        rel.setBrand(b);
                        rel.setRelatedName(r.path("name").asText());
                        rel.setNormalizedRelated(TextNormalizer.normalize(r.path("name").asText()));
                        rel.setRelationshipType(RelationshipType.valueOf(r.path("type").asText()));
                        if (!rel.getNormalizedRelated().isEmpty()) b.getRelationships().add(rel);
                    } catch (IllegalArgumentException ignored) {
                        // unknown relationship type: skipped
                    }
                }
                brands.save(b);
                added++;
            }
            totalAdded += added;
            allChanged.addAll(changed);
            results.add(new ProviderResult(provider.id(), true, added, unchanged, changed, invalid));
        }
        if (totalAdded > 0 || !allChanged.isEmpty()) {
            String en = totalAdded + " new entries pending review; " + allChanged.size() + " entries differ: "
                    + String.join("; ", allChanged.stream().limit(10).toList());
            String az = totalAdded + " yeni qeyd yoxlanılmanı gözləyir; " + allChanged.size() + " qeyd fərqlənir: "
                    + String.join("; ", allChanged.stream().limit(10).toList());
            notifications.notify(Notification.Type.BOYCOTT_UPDATE, Notification.Severity.INFO, RoleName.ADMIN, null,
                    new NotificationService.Message("Boycott database update", "Boykot bazası yeniləməsi", en, az),
                    null);
            matching.reevaluateAll();
        }
        audit.log("BOYCOTT_FEED_REFRESH", "BOYCOTT_BRAND", null, Map.of("results", results.toString()));
        return results;
    }
}
