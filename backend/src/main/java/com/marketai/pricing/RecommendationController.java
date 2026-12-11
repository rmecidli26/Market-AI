package com.marketai.pricing;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.boycott.BoycottStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/recommendations")
@PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
public class RecommendationController {
    private final RecommendationService service;
    private final PriceRecommendationRepository repo;
    private final ObjectMapper mapper;

    public RecommendationController(RecommendationService service, PriceRecommendationRepository repo,
                                    ObjectMapper mapper) {
        this.service = service;
        this.repo = repo;
        this.mapper = mapper;
    }

    public record DecisionRequest(@DecimalMin("0") @DecimalMax("95") Double discountPct, @Size(max = 500) String note) {
    }

    public record RecommendationDto(Long id, Long productId, String productName, String brand, String category,
                                    BoycottStatus boycottStatus, int stock, LocalDate expirationDate, int daysToExpiry,
                                    BigDecimal originalPrice, BigDecimal currentPrice, BigDecimal recommendedPrice,
                                    BigDecimal recommendedDiscountPct, BigDecimal expectedSales,
                                    BigDecimal expectedRemaining, BigDecimal expectedRevenue, BigDecimal expectedProfit,
                                    BigDecimal baselineRevenue, BigDecimal baselineRemaining,
                                    BigDecimal competitorUnitPrice, String method, String explanationEn,
                                    String explanationAz, List<Map<String, Object>> scenarios, String status,
                                    BigDecimal finalDiscountPct, BigDecimal finalPrice, Instant decidedAt,
                                    String decisionNote, Instant createdAt) {
    }

    RecommendationDto toDto(PriceRecommendation r) {
        List<Map<String, Object>> scenarios;
        try {
            scenarios = mapper.readValue(r.getScenariosJson(), new TypeReference<>() {
            });
        } catch (Exception e) {
            scenarios = List.of();
        }
        var p = r.getProduct();
        return new RecommendationDto(r.getId(), p.getId(), p.getName(), p.getBrand() == null ? null : p.getBrand().getName(),
                p.getCategory().getName(), p.getBoycottStatus(), r.getStockAtRecommendation(), p.getExpirationDate(),
                r.getDaysToExpiry(), r.getOriginalPrice(), r.getCurrentPrice(), r.getRecommendedPrice(),
                r.getRecommendedDiscountPct(), r.getExpectedSales(), r.getExpectedRemaining(), r.getExpectedRevenue(),
                r.getExpectedProfit(), r.getBaselineRevenue(), r.getBaselineRemaining(), r.getCompetitorUnitPrice(),
                r.getMethod(), r.getExplanationEn(), r.getExplanationAz(), scenarios, r.getStatus().name(),
                r.getFinalDiscountPct(), r.getFinalPrice(), r.getDecidedAt(), r.getDecisionNote(), r.getCreatedAt());
    }

    @GetMapping
    public List<RecommendationDto> list(@RequestParam(defaultValue = "PENDING") String status) {
        if ("ALL".equalsIgnoreCase(status)) {
            return repo.findTop100ByOrderByCreatedAtDesc().stream().map(this::toDto).toList();
        }
        PriceRecommendation.Status s = PriceRecommendation.Status.valueOf(status.toUpperCase(Locale.ROOT));
        return repo.findByStatusInOrderByCreatedAtDesc(List.of(s)).stream()
                // defence in depth: never show a boycott-restricted product as a pending discount
                .filter(r -> s != PriceRecommendation.Status.PENDING
                        || r.getProduct().getBoycottStatus() != BoycottStatus.RESTRICTED)
                .map(this::toDto).toList();
    }

    @PostMapping("/generate")
    public RecommendationService.GenerationSummary generate() {
        service.cancelInvalidPending();
        return service.generate();
    }

    @PostMapping("/{id}/approve")
    public RecommendationDto approve(@PathVariable long id, @Valid @RequestBody(required = false) DecisionRequest req) {
        return toDto(service.approve(id, null, req == null ? null : req.note()));
    }

    @PostMapping("/{id}/modify")
    public RecommendationDto modify(@PathVariable long id, @Valid @RequestBody DecisionRequest req) {
        if (req.discountPct() == null) throw new IllegalArgumentException("discountPct required");
        return toDto(service.approve(id, req.discountPct(), req.note()));
    }

    @PostMapping("/{id}/reject")
    public RecommendationDto reject(@PathVariable long id, @Valid @RequestBody(required = false) DecisionRequest req) {
        return toDto(service.reject(id, req == null ? null : req.note()));
    }

    @GetMapping("/accuracy")
    public Map<String, Object> accuracy() {
        service.evaluatePastPredictions();
        return service.accuracy();
    }

    @PostMapping("/products/{productId}/reset-price")
    public void resetPrice(@PathVariable long productId) {
        service.resetPrice(productId);
    }
}
