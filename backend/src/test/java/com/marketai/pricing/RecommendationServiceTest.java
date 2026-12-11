package com.marketai.pricing;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.TestData;
import com.marketai.audit.AuditService;
import com.marketai.boycott.BoycottStatus;
import com.marketai.common.ApiException;
import com.marketai.competitor.CompetitorService;
import com.marketai.ml.MlClient;
import com.marketai.ml.MlPredictionRepository;
import com.marketai.notification.NotificationService;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.settings.SettingsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SuppressWarnings("unchecked")
class RecommendationServiceTest {
    final ObjectMapper mapper = new ObjectMapper();
    ProductRepository products = mock(ProductRepository.class);
    PriceRecommendationRepository recs = mock(PriceRecommendationRepository.class);
    PriceHistoryRepository history = mock(PriceHistoryRepository.class);
    MlPredictionRepository predictions = mock(MlPredictionRepository.class);
    MlClient ml = mock(MlClient.class);
    CompetitorService competitors = mock(CompetitorService.class);
    SettingsService settings = mock(SettingsService.class);
    JdbcTemplate jdbc = mock(JdbcTemplate.class);
    RecommendationService service;

    final LocalDate today = LocalDate.now();
    final Product milk = TestData.product(1, "Milk 1L", 100, today.plusDays(3), BoycottStatus.CLEAR);
    final Product coke = TestData.product(2, "Coca-Cola 1L", 120, today.plusDays(5), BoycottStatus.RESTRICTED);
    final Product review = TestData.product(3, "Doritos", 40, today.plusDays(4), BoycottStatus.UNDER_REVIEW);

    @BeforeEach
    void setUp() {
        service = new RecommendationService(products, recs, history, predictions, ml, competitors, settings,
                mock(NotificationService.class), mock(AuditService.class), jdbc, mapper);
        when(settings.getInt("pricing.candidate_days")).thenReturn(14);
        when(settings.getDouble("pricing.cost_floor_margin_pct")).thenReturn(0.0);
        when(settings.getDouble("pricing.min_discount_pct")).thenReturn(5.0);
        when(settings.getDouble("pricing.max_discount_pct")).thenReturn(50.0);
        when(settings.getDouble("pricing.discount_step_pct")).thenReturn(10.0);
        when(settings.getDouble("pricing.waste_penalty_weight")).thenReturn(0.25);
        when(settings.getBool("boycott.block_under_review")).thenReturn(true);
        when(jdbc.queryForList(anyString(), any(), any())).thenAnswer(i -> new ArrayList<>());
        when(competitors.comparablePackagePrice(any())).thenReturn(Optional.empty());
        when(recs.findFirstByProduct_IdAndStatus(anyLong(), any())).thenReturn(Optional.empty());
    }

    JsonNode scenarios(long pid) {
        List<Map<String, Object>> rows = new ArrayList<>();
        double[][] grid = {{0, 2.00, 40.6}, {10, 1.80, 48.2}, {20, 1.60, 59.5}, {30, 1.40, 65.2}};
        for (double[] g : grid) {
            double sold = g[2];
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("discount_pct", g[0]);
            m.put("price", g[1]);
            m.put("expected_sales", sold);
            m.put("expected_unsold", 100 - sold);
            m.put("prob_unsold", 1.0);
            m.put("expected_revenue", Math.round(sold * g[1] * 100) / 100.0);
            m.put("expected_profit", Math.round((sold * g[1] - 130) * 100) / 100.0);
            m.put("method", "ML_XGBOOST");
            m.put("model_version", "vtest");
            m.put("horizon_days", 3);
            m.put("explanation", "test");
            rows.add(m);
        }
        return mapper.valueToTree(Map.of("results", List.of(Map.of("product_id", pid, "scenarios", rows))));
    }

    @Test
    void boycottAndReviewProductsAreNeverSentToTheOptimiser() {
        when(products.findExpiringBetween(any(), any())).thenReturn(List.of(milk, coke, review));
        when(ml.predict(anyList())).thenReturn(mapper.valueToTree(Map.of("predictions", List.of())));
        when(ml.scenarios(anyList())).thenReturn(scenarios(1));

        var summary = service.generate();

        ArgumentCaptor<List<Map<String, Object>>> items = ArgumentCaptor.forClass(List.class);
        verify(ml).scenarios(items.capture());
        assertThat(items.getValue()).hasSize(1);
        assertThat(((Map<String, Object>) items.getValue().get(0).get("product")).get("product_id")).isEqualTo(1L);
        assertThat(summary.skipped()).containsEntry("BOYCOTT_RESTRICTED", 1).containsEntry("BOYCOTT_UNDER_REVIEW", 1);

        ArgumentCaptor<PriceRecommendation> saved = ArgumentCaptor.forClass(PriceRecommendation.class);
        verify(recs).save(saved.capture());
        PriceRecommendation r = saved.getValue();
        assertThat(r.getProduct().getId()).isEqualTo(1L);
        assertThat(r.getRecommendedDiscountPct()).isEqualByComparingTo("20");
        assertThat(r.getRecommendedPrice()).isEqualByComparingTo("1.60");
        assertThat(r.getExplanationEn()).contains("No verified competitor price available");
        assertThat(r.getExplanationAz()).contains("Təsdiqlənmiş rəqib qiyməti yoxdur");
        // forecasts are still produced for the boycott product (forecasting is allowed, discounting is not)
        verify(ml).predict(argThat(l -> l.size() == 3));
    }

    @Test
    void approvalRechecksBoycottStatus() {
        PriceRecommendation r = new PriceRecommendation();
        r.setId(9L);
        r.setProduct(coke);
        r.setRecommendedDiscountPct(new BigDecimal("20"));
        r.setStatus(PriceRecommendation.Status.PENDING);
        when(recs.findById(9L)).thenReturn(Optional.of(r));
        when(products.findById(2L)).thenReturn(Optional.of(coke));

        assertThatThrownBy(() -> service.approve(9L, null, null))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("PRICING_RESTRICTED");
        assertThat(coke.getCurrentPrice()).isEqualByComparingTo("2.00");
        verify(history, never()).save(any());
    }

    @Test
    void approvalRejectsExpiredProduct() {
        Product expired = TestData.product(5, "Old milk", 10, today.minusDays(1), BoycottStatus.CLEAR);
        PriceRecommendation r = new PriceRecommendation();
        r.setProduct(expired);
        r.setRecommendedDiscountPct(new BigDecimal("20"));
        when(recs.findById(5L)).thenReturn(Optional.of(r));
        when(products.findById(5L)).thenReturn(Optional.of(expired));
        assertThatThrownBy(() -> service.approve(5L, null, null)).extracting("code").isEqualTo("PRICING_RESTRICTED");
    }

    @Test
    void modifiedDiscountMustRespectLimitsAndFloor() {
        PriceRecommendation r = new PriceRecommendation();
        r.setProduct(milk);
        r.setRecommendedDiscountPct(new BigDecimal("20"));
        r.setScenariosJson("[]");
        when(recs.findById(1L)).thenReturn(Optional.of(r));
        when(products.findById(1L)).thenReturn(Optional.of(milk));
        assertThatThrownBy(() -> service.approve(1L, 60.0, null)).extracting("code").isEqualTo("DISCOUNT_OUT_OF_RANGE");
        assertThatThrownBy(() -> service.approve(1L, 40.0, null)).extracting("code").isEqualTo("BELOW_PRICE_FLOOR");
        var ok = service.approve(1L, 25.0, "manager choice");
        assertThat(ok.getStatus()).isEqualTo(PriceRecommendation.Status.MODIFIED);
        assertThat(milk.getCurrentPrice()).isEqualByComparingTo("1.50");
    }
}
