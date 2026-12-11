package com.marketai.importexport;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.audit.AuditService;
import com.marketai.boycott.*;
import com.marketai.catalog.CatalogService;
import com.marketai.catalog.Category;
import com.marketai.competitor.CompetitorService;
import com.marketai.inventory.InventoryService;
import com.marketai.ml.MlClient;
import com.marketai.notification.NotificationService;
import com.marketai.product.ProductRepository;
import com.marketai.product.ProductService;
import com.marketai.settings.SettingsService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ImportServiceTest {
    final ObjectMapper mapper = new ObjectMapper();
    MlClient ml = mock(MlClient.class);
    CatalogService catalog = mock(CatalogService.class);
    ProductRepository products = mock(ProductRepository.class);
    ProductService productService = mock(ProductService.class);
    BoycottMatchingService boycott = mock(BoycottMatchingService.class);
    SettingsService settings = mock(SettingsService.class);

    ImportService service() {
        return new ImportService(ml, catalog, products, productService, mock(InventoryService.class), boycott,
                mock(CompetitorService.class), settings, mock(NotificationService.class), mock(ImportJobRepository.class),
                mock(AuditService.class), mapper);
    }

    static final byte[] XLSX = {'P', 'K', 3, 4, 0, 0};

    @Test
    void rejectsFilesThatAreNotXlsx() {
        var s = service();
        assertThatThrownBy(() -> s.importProducts(new MockMultipartFile("file", "data.csv", "text/csv", "a,b".getBytes()), false))
                .extracting("code").isEqualTo("NOT_XLSX");
        assertThatThrownBy(() -> s.importProducts(new MockMultipartFile("file", "fake.xlsx", null, "hello".getBytes()), false))
                .extracting("code").isEqualTo("NOT_XLSX");
        assertThatThrownBy(() -> s.importProducts(new MockMultipartFile("file", "empty.xlsx", null, new byte[0]), false))
                .extracting("code").isEqualTo("EMPTY_FILE");
    }

    @Test
    void previewShowsBoycottMatchesUnknownCategoriesAndDoesNotPersist() {
        Map<String, Object> ulker = new LinkedHashMap<>(Map.of("name", "Ülker Wafer", "brand", "Ülker", "category", "Confectionery",
                "quantity", 10, "cost_price", 0.35, "original_price", 0.60, "current_price", 0.50));
        Map<String, Object> bad = new LinkedHashMap<>(Map.of("name", "Mystery", "category", "Spaceships", "quantity", 1,
                "cost_price", 1, "original_price", 2));
        var parsed = mapper.valueToTree(Map.of("valid_structure", true, "missing_columns", List.of(),
                "unknown_columns", List.of(), "rows", List.of(
                        Map.of("row", 2, "data", ulker, "errors", List.of(), "warnings", List.of(), "valid", true),
                        Map.of("row", 3, "data", bad, "errors", List.of(), "warnings", List.of(), "valid", true))));
        when(ml.parseExcel(eq("products"), any(), any())).thenReturn((com.fasterxml.jackson.databind.JsonNode) parsed);
        Category conf = new Category();
        conf.setId(3L);
        when(catalog.findCategory("Confectionery")).thenReturn(Optional.of(conf));
        when(catalog.findCategory("Spaceships")).thenReturn(Optional.empty());
        when(products.findFirstByNormalizedNameAndBrand_NormalizedNameAndActiveTrue(anyString(), anyString())).thenReturn(Optional.empty());
        when(products.findFirstByNormalizedNameAndBrandIsNullAndActiveTrue(anyString())).thenReturn(Optional.empty());
        var entry = new BoycottMatcher.Entry(1, "Ülker", BoycottCategory.COMMUNITY_REPORTED, VerificationStatus.VERIFIED,
                true, List.of(), Map.of(), List.of());
        var matcher = new BoycottMatcher(List.of(entry), new BoycottMatcher.Policy(EnumSet.of(BoycottCategory.COMMUNITY_REPORTED), 0.88));
        when(boycott.matcher()).thenReturn(matcher);
        when(boycott.preview(any(), any(), any(), any())).thenAnswer(i -> matcher.evaluate(
                new BoycottMatcher.ProductFacts(i.getArgument(1), null, i.getArgument(2), i.getArgument(3))));
        when(settings.getBool("boycott.block_under_review")).thenReturn(true);

        var result = service().importProducts(new MockMultipartFile("file", "p.xlsx", null, XLSX), false);

        assertThat(result.committed()).isFalse();
        assertThat(result.validRows()).isEqualTo(1);
        var first = result.rows().get(0);
        assertThat(first.boycott().get("status")).isEqualTo("RESTRICTED");
        // the discount in the file is removed for a boycott-restricted product
        assertThat(new java.math.BigDecimal(first.data().get("current_price").toString())).isEqualByComparingTo("0.60");
        assertThat(first.warnings()).anySatisfy(w -> assertThat(w.get("code")).isEqualTo("DISCOUNT_REMOVED_BOYCOTT"));
        assertThat(result.rows().get(1).errors()).anySatisfy(e -> assertThat(e.get("code")).isEqualTo("UNKNOWN_CATEGORY"));
        verifyNoInteractions(productService);
    }
}
