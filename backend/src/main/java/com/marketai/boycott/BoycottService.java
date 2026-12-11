package com.marketai.boycott;

import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.common.TextNormalizer;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.security.CurrentUser;
import com.marketai.settings.SettingsService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
public class BoycottService {
    private final BoycottBrandRepository brands;
    private final BoycottSourceRepository sources;
    private final BoycottMatchReviewRepository reviews;
    private final ProductRepository products;
    private final BoycottMatchingService matching;
    private final SettingsService settings;
    private final AuditService audit;

    public BoycottService(BoycottBrandRepository brands, BoycottSourceRepository sources,
                          BoycottMatchReviewRepository reviews, ProductRepository products,
                          BoycottMatchingService matching, SettingsService settings, AuditService audit) {
        this.brands = brands;
        this.sources = sources;
        this.reviews = reviews;
        this.products = products;
        this.matching = matching;
        this.settings = settings;
        this.audit = audit;
    }

    // ---------- DTOs ----------
    public record SourceDto(Long id, String title, String url, String publisher, SourceType sourceType,
                            LocalDate publishedDate, LocalDate accessedDate, String notes) {
        static SourceDto of(BoycottSource s) {
            return s == null ? null : new SourceDto(s.getId(), s.getTitle(), s.getUrl(), s.getPublisher(),
                    s.getSourceType(), s.getPublishedDate(), s.getAccessedDate(), s.getNotes());
        }
    }

    public record RelationshipDto(String name, RelationshipType type, String sourceUrl) {
    }

    public record PrefixDto(String prefix, String verifiedSource) {
    }

    public record BrandDto(Long id, String brandName, String parentCompany, BoycottCategory category, String reason,
                           String evidenceNote, VerificationStatus verificationStatus, boolean active, String origin,
                           LocalDate dateVerified, Instant lastUpdated, SourceDto primarySource, List<SourceDto> sources,
                           List<String> aliases, List<RelationshipDto> relationships, List<PrefixDto> barcodePrefixes,
                           boolean restrictsPricing) {
    }

    public record SourceRequest(@NotBlank @Size(max = 300) String title,
                                @NotBlank @Size(max = 600) @Pattern(regexp = "^https?://.+") String url,
                                @NotBlank @Size(max = 200) String publisher, @NotNull SourceType sourceType,
                                LocalDate publishedDate, @Size(max = 2000) String notes) {
    }

    public record BrandRequest(@NotBlank @Size(max = 200) String brandName, @Size(max = 200) String parentCompany,
                               @NotNull BoycottCategory category, @NotBlank @Size(max = 2000) String reason,
                               @Size(max = 2000) String evidenceNote, VerificationStatus verificationStatus,
                               Boolean active, Long primarySourceId, @Valid SourceRequest newSource,
                               List<@NotBlank @Size(max = 200) String> aliases,
                               List<@Valid RelationshipRequest> relationships,
                               List<@Valid PrefixRequest> barcodePrefixes) {
    }

    public record RelationshipRequest(@NotBlank @Size(max = 200) String name, @NotNull RelationshipType type) {
    }

    public record PrefixRequest(@NotBlank @Pattern(regexp = "^[0-9]{6,13}$") String prefix,
                                @NotBlank @Pattern(regexp = "^https?://.+") String verifiedSource) {
    }

    public record ReviewDto(Long id, Long productId, String productName, String productBrand, Long boycottBrandId,
                            String boycottBrandName, BoycottCategory category, String matchType, double confidence,
                            String matchedText, Instant createdAt) {
    }

    // ---------- queries ----------
    @Transactional(readOnly = true)
    public List<BrandDto> list() {
        Set<String> restricted = settings.restrictedBoycottCategories();
        return brands.findAllWithAliases().stream().map(b -> toDto(b, restricted)).toList();
    }

    @Transactional(readOnly = true)
    public BrandDto get(long id) {
        return toDto(find(id), settings.restrictedBoycottCategories());
    }

    BrandDto toDto(BoycottBrand b, Set<String> restricted) {
        return new BrandDto(b.getId(), b.getBrandName(), b.getParentCompany(), b.getCategory(), b.getReason(),
                b.getEvidenceNote(), b.getVerificationStatus(), b.isActive(), b.getOrigin(), b.getDateVerified(),
                b.getLastUpdated(), SourceDto.of(b.getPrimarySource()),
                b.getSources().stream().map(SourceDto::of).toList(),
                b.getAliases().stream().map(BoycottAlias::getAlias).toList(),
                b.getRelationships().stream().map(r -> new RelationshipDto(r.getRelatedName(), r.getRelationshipType(),
                        r.getSource() == null ? null : r.getSource().getUrl())).toList(),
                b.getBarcodePrefixes().stream().map(p -> new PrefixDto(p.getPrefix(), p.getVerifiedSource())).toList(),
                b.isActive() && b.getVerificationStatus() == VerificationStatus.VERIFIED
                        && restricted.contains(b.getCategory().name()));
    }

    public List<SourceDto> sources() {
        return sources.findAll().stream().map(SourceDto::of).toList();
    }

    @Transactional(readOnly = true)
    public List<ReviewDto> pendingReviews() {
        return reviews.findByStatusOrderByCreatedAtDesc(BoycottMatchReview.Status.PENDING).stream().map(r -> {
            Product p = products.findById(r.getProductId()).orElse(null);
            return new ReviewDto(r.getId(), r.getProductId(), p == null ? "?" : p.getName(),
                    p == null || p.getBrand() == null ? null : p.getBrand().getName(), r.getBoycottBrand().getId(),
                    r.getBoycottBrand().getBrandName(), r.getBoycottBrand().getCategory(), r.getMatchType(),
                    r.getConfidence().doubleValue(), r.getMatchedText(), r.getCreatedAt());
        }).toList();
    }

    // ---------- commands ----------
    @Transactional
    public BrandDto create(BrandRequest req) {
        String norm = TextNormalizer.normalize(req.brandName());
        if (norm.isEmpty()) throw ApiException.badRequest("INVALID_NAME", "Brand name is empty after normalisation");
        if (brands.findByNormalizedName(norm).isPresent()) {
            throw ApiException.conflict("BOYCOTT_BRAND_EXISTS", "A boycott entry for this brand already exists");
        }
        BoycottBrand b = new BoycottBrand();
        b.setOrigin("MANUAL");
        applyRequest(b, req, norm);
        brands.save(b);
        audit.log("BOYCOTT_BRAND_CREATED", "BOYCOTT_BRAND", b.getId(), Map.of("brand", b.getBrandName(),
                "category", b.getCategory().name()));
        matching.reevaluateAll();
        return get(b.getId());
    }

    @Transactional
    public BrandDto update(long id, BrandRequest req) {
        BoycottBrand b = find(id);
        String norm = TextNormalizer.normalize(req.brandName());
        brands.findByNormalizedName(norm).filter(o -> !o.getId().equals(id)).ifPresent(o -> {
            throw ApiException.conflict("BOYCOTT_BRAND_EXISTS", "Another entry already uses this brand name");
        });
        Map<String, Object> before = Map.of("category", b.getCategory().name(), "status", b.getVerificationStatus().name());
        applyRequest(b, req, norm);
        brands.save(b);
        audit.log("BOYCOTT_BRAND_UPDATED", "BOYCOTT_BRAND", id, Map.of("before", before,
                "after", Map.of("category", b.getCategory().name(), "status", b.getVerificationStatus().name())));
        matching.reevaluateAll();
        return get(id);
    }

    private void applyRequest(BoycottBrand b, BrandRequest req, String norm) {
        b.setBrandName(TextNormalizer.cleanDisplay(req.brandName()));
        b.setNormalizedName(norm);
        b.setParentCompany(TextNormalizer.cleanDisplay(req.parentCompany()));
        b.setCategory(req.category());
        b.setReason(req.reason().strip());
        b.setEvidenceNote(req.evidenceNote());
        if (req.active() != null) b.setActive(req.active());
        VerificationStatus newStatus = req.verificationStatus() == null ? b.getVerificationStatus() : req.verificationStatus();
        BoycottSource src = resolveSource(req.primarySourceId(), req.newSource());
        if (src != null) {
            b.setPrimarySource(src);
            b.getSources().add(src);
        }
        if (newStatus == VerificationStatus.VERIFIED && b.getPrimarySource() == null) {
            throw ApiException.badRequest("SOURCE_REQUIRED", "A VERIFIED entry must cite a source");
        }
        if (newStatus == VerificationStatus.VERIFIED && b.getVerificationStatus() != VerificationStatus.VERIFIED) {
            b.setDateVerified(LocalDate.now());
            b.setVerifiedBy(CurrentUser.idOrNull());
        }
        b.setVerificationStatus(newStatus);

        if (req.aliases() != null) {
            b.getAliases().clear();
            Set<String> seen = new HashSet<>();
            for (String a : req.aliases()) {
                String na = TextNormalizer.normalize(a);
                if (na.isEmpty() || na.equals(norm) || !seen.add(na)) continue;
                BoycottAlias alias = new BoycottAlias();
                alias.setBrand(b);
                alias.setAlias(TextNormalizer.cleanDisplay(a));
                alias.setNormalizedAlias(na);
                b.getAliases().add(alias);
            }
        }
        if (req.relationships() != null) {
            b.getRelationships().clear();
            Set<String> seen = new HashSet<>();
            for (RelationshipRequest r : req.relationships()) {
                String nr = TextNormalizer.normalize(r.name());
                if (nr.isEmpty() || !seen.add(nr + "|" + r.type())) continue;
                BoycottRelationship rel = new BoycottRelationship();
                rel.setBrand(b);
                rel.setRelatedName(TextNormalizer.cleanDisplay(r.name()));
                rel.setNormalizedRelated(nr);
                rel.setRelationshipType(r.type());
                b.getRelationships().add(rel);
            }
        }
        if (req.barcodePrefixes() != null) {
            b.getBarcodePrefixes().clear();
            for (PrefixRequest pr : req.barcodePrefixes()) {
                BoycottBarcodePrefix p = new BoycottBarcodePrefix();
                p.setBrand(b);
                p.setPrefix(pr.prefix());
                p.setVerifiedSource(pr.verifiedSource());
                b.getBarcodePrefixes().add(p);
            }
        }
    }

    private BoycottSource resolveSource(Long id, SourceRequest req) {
        if (id != null) return sources.findById(id).orElseThrow(() -> ApiException.notFound("Source"));
        if (req == null) return null;
        return sources.findByUrl(req.url()).orElseGet(() -> {
            BoycottSource s = new BoycottSource();
            s.setTitle(req.title());
            s.setUrl(req.url());
            s.setPublisher(req.publisher());
            s.setSourceType(req.sourceType());
            s.setPublishedDate(req.publishedDate());
            s.setAccessedDate(LocalDate.now());
            s.setNotes(req.notes());
            return sources.save(s);
        });
    }

    @Transactional
    public BrandDto setStatus(long id, VerificationStatus status) {
        BoycottBrand b = find(id);
        if (status == VerificationStatus.VERIFIED && b.getPrimarySource() == null) {
            throw ApiException.badRequest("SOURCE_REQUIRED", "A VERIFIED entry must cite a source");
        }
        VerificationStatus old = b.getVerificationStatus();
        b.setVerificationStatus(status);
        if (status == VerificationStatus.VERIFIED) {
            b.setDateVerified(LocalDate.now());
            b.setVerifiedBy(CurrentUser.idOrNull());
        }
        brands.save(b);
        audit.log("BOYCOTT_BRAND_STATUS", "BOYCOTT_BRAND", id, Map.of("from", old.name(), "to", status.name()));
        matching.reevaluateAll();
        return get(id);
    }

    @Transactional
    public void delete(long id) {
        BoycottBrand b = find(id);
        products.findAll().stream().filter(p -> p.getBoycottBrand() != null && p.getBoycottBrand().getId().equals(id))
                .forEach(p -> {
                    p.setBoycottBrand(null);
                    p.setBoycottOverride(null);
                    products.save(p);
                });
        brands.delete(b);
        audit.log("BOYCOTT_BRAND_DELETED", "BOYCOTT_BRAND", id, Map.of("brand", b.getBrandName()));
        matching.reevaluateAll();
    }

    @Transactional
    public SourceDto createSource(SourceRequest req) {
        if (sources.findByUrl(req.url()).isPresent()) {
            throw ApiException.conflict("SOURCE_EXISTS", "A source with this URL already exists");
        }
        BoycottSource s = resolveSource(null, req);
        audit.log("BOYCOTT_SOURCE_CREATED", "BOYCOTT_SOURCE", s.getId(), Map.of("url", s.getUrl()));
        return SourceDto.of(s);
    }

    /** Admin decision on an uncertain match. confirm=true restricts the product, false clears it. */
    @Transactional
    public void decideReview(long reviewId, boolean confirm) {
        BoycottMatchReview r = reviews.findById(reviewId).orElseThrow(() -> ApiException.notFound("Review"));
        if (r.getStatus() != BoycottMatchReview.Status.PENDING) {
            throw ApiException.conflict("ALREADY_DECIDED", "This review was already decided");
        }
        Product p = products.findById(r.getProductId()).orElseThrow(() -> ApiException.notFound("Product"));
        r.setStatus(confirm ? BoycottMatchReview.Status.CONFIRMED : BoycottMatchReview.Status.DISMISSED);
        r.setReviewedAt(Instant.now());
        r.setReviewedBy(CurrentUser.idOrNull());
        reviews.save(r);
        p.setBoycottOverride(confirm ? "FORCE_RESTRICTED" : "FORCE_CLEAR");
        if (confirm) p.setBoycottBrand(r.getBoycottBrand());
        matching.evaluate(p);
        audit.log(confirm ? "BOYCOTT_MATCH_CONFIRMED" : "BOYCOTT_MATCH_DISMISSED", "PRODUCT", p.getId(),
                Map.of("boycottBrand", r.getBoycottBrand().getBrandName(), "matchType", r.getMatchType()));
    }

    /** Remove an administrator override so automatic matching applies again. */
    @Transactional
    public void clearOverride(long productId) {
        Product p = products.findById(productId).orElseThrow(() -> ApiException.notFound("Product"));
        p.setBoycottOverride(null);
        matching.evaluate(p);
        audit.log("BOYCOTT_OVERRIDE_CLEARED", "PRODUCT", productId, Map.of());
    }

    private BoycottBrand find(long id) {
        return brands.findById(id).orElseThrow(() -> ApiException.notFound("Boycott entry"));
    }
}
