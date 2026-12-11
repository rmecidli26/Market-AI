package com.marketai.integration;

import com.marketai.boycott.BoycottMatchingService;
import com.marketai.boycott.BoycottStatus;
import com.marketai.common.ApiException;
import com.marketai.ml.MlClient;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.sales.SaleService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Full stack against a real PostgreSQL (Flyway migrations + synthetic demo data + Hibernate schema
 * validation). Skipped automatically when Docker is not available.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(properties = {
        "spring.jpa.hibernate.ddl-auto=validate",
        "spring.flyway.locations=classpath:db/migration,classpath:db/demo",
        "app.jwt.secret=integration-secret-integration-secret-1234",
        "app.ml.auto-train-on-startup=false",
        "app.uploads-dir=build/it-uploads"})
class MarketAiIntegrationTest {
    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:16-alpine");

    @MockBean
    MlClient ml; // the ML service is not started in this test

    @Autowired
    ProductRepository products;
    @Autowired
    BoycottMatchingService boycott;
    @Autowired
    SaleService sales;
    @Autowired
    JdbcTemplate jdbc;

    Product byBarcode(String barcode) {
        return products.findByBarcode(barcode).orElseThrow();
    }

    @Test
    void boycottMatchingOnSeededCatalogue() {
        boycott.reevaluateAll();
        assertThat(byBarcode("2000000000103").getBoycottStatus()).isEqualTo(BoycottStatus.RESTRICTED); // Ülker
        assertThat(byBarcode("2000000000110").getBoycottStatus()).isEqualTo(BoycottStatus.CLEAR);      // ETİ
        assertThat(byBarcode("2000000000134").getBoycottStatus()).isEqualTo(BoycottStatus.RESTRICTED); // Coca-Cola
        assertThat(byBarcode("2000000000141").getBoycottStatus()).isEqualTo(BoycottStatus.RESTRICTED); // Pepsi -> PepsiCo
        assertThat(byBarcode("2000000000257").getBoycottStatus()).isEqualTo(BoycottStatus.UNDER_REVIEW); // Doritos (name only)
        assertThat(byBarcode("2000000000011").getBoycottStatus()).isEqualTo(BoycottStatus.CLEAR);      // milk
        Long reviews = jdbc.queryForObject("SELECT count(*) FROM boycott_match_reviews WHERE status = 'PENDING'", Long.class);
        assertThat(reviews).isGreaterThanOrEqualTo(1);
    }

    @Test
    void expiredProductsCannotBeSold() {
        Product croissant = byBarcode("2000000000097"); // expired yesterday in the demo data
        assertThatThrownBy(() -> sales.record(new SaleService.SaleRequest(
                List.of(new SaleService.ItemRequest(croissant.getId(), 1)))))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("PRODUCT_EXPIRED");
    }

    @Test
    void recordingASaleUpdatesStockAndTrainingHistory() {
        Product milk = byBarcode("2000000000011");
        Integer before = jdbc.queryForObject("SELECT quantity FROM inventory WHERE product_id = ?", Integer.class, milk.getId());
        sales.record(new SaleService.SaleRequest(List.of(new SaleService.ItemRequest(milk.getId(), 3))));
        Integer after = jdbc.queryForObject("SELECT quantity FROM inventory WHERE product_id = ?", Integer.class, milk.getId());
        Integer today = jdbc.queryForObject("SELECT quantity_sold FROM historical_sales WHERE product_id = ? AND sale_date = CURRENT_DATE",
                Integer.class, milk.getId());
        assertThat(after).isEqualTo(before - 3);
        assertThat(today).isGreaterThanOrEqualTo(3);
    }

    @Test
    void demoDataIsLabelledSynthetic() {
        Long nonSynthetic = jdbc.queryForObject("SELECT count(*) FROM historical_sales WHERE NOT is_synthetic AND sale_date < CURRENT_DATE", Long.class);
        assertThat(nonSynthetic).isZero();
        Long realCompetitorPrices = jdbc.queryForObject("SELECT count(*) FROM competitor_prices", Long.class);
        assertThat(realCompetitorPrices).isZero(); // nothing is invented
    }
}
