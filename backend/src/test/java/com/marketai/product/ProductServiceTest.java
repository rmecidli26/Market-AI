package com.marketai.product;

import com.marketai.TestData;
import com.marketai.audit.AuditService;
import com.marketai.boycott.BoycottMatchingService;
import com.marketai.boycott.BoycottStatus;
import com.marketai.catalog.CatalogService;
import com.marketai.catalog.CategoryRepository;
import com.marketai.common.ApiException;
import com.marketai.inventory.InventoryService;
import com.marketai.pricing.PriceHistoryRepository;
import com.marketai.settings.SettingsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProductServiceTest {
    ProductRepository products = mock(ProductRepository.class);
    CategoryRepository categories = mock(CategoryRepository.class);
    BoycottMatchingService boycott = mock(BoycottMatchingService.class);
    SettingsService settings = mock(SettingsService.class);
    ProductService service;

    @BeforeEach
    void setUp() {
        service = new ProductService(products, categories, mock(CatalogService.class), mock(InventoryService.class),
                boycott, mock(PriceHistoryRepository.class), new ProductMapper(settings), mock(AuditService.class));
        when(settings.getInt("expiry.critical_days")).thenReturn(2);
        when(settings.getInt("expiry.soon_days")).thenReturn(7);
        when(settings.getBool("boycott.block_under_review")).thenReturn(true);
        var cat = TestData.product(0, "x", 0, null, BoycottStatus.CLEAR).getCategory();
        when(categories.findById(1L)).thenReturn(Optional.of(cat));
        when(products.save(any())).thenAnswer(i -> i.getArgument(0));
    }

    ProductRequest req(String barcode, LocalDate exp, String current) {
        return new ProductRequest("Ülker Wafer", "Ülker", null, 1L, null, barcode, null, null, "PCS",
                new BigDecimal("0.35"), new BigDecimal("0.60"), current == null ? null : new BigDecimal(current), null,
                exp, null, 10, 5);
    }

    @Test
    void rejectsAlreadyExpiredProducts() {
        assertThatThrownBy(() -> service.create(req(null, LocalDate.now().minusDays(1), null)))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("ALREADY_EXPIRED");
    }

    @Test
    void rejectsDuplicateBarcode() {
        when(products.existsByBarcode("2000000000103")).thenReturn(true);
        assertThatThrownBy(() -> service.create(req("2000000000103", LocalDate.now().plusDays(30), null)))
                .extracting("code").isEqualTo("DUPLICATE_BARCODE");
    }

    @Test
    void boycottRestrictedProductsCannotBeDiscountedManually() {
        doAnswer(i -> {
            ((Product) i.getArgument(0)).setBoycottStatus(BoycottStatus.RESTRICTED);
            return BoycottStatus.RESTRICTED;
        }).when(boycott).evaluate(any());
        assertThatThrownBy(() -> service.create(req(null, LocalDate.now().plusDays(30), "0.50")))
                .extracting("code").isEqualTo("PRICING_RESTRICTED");
    }

    @Test
    void mapperMarksRestrictionAndAvailability() {
        var mapper = new ProductMapper(settings);
        Product expired = TestData.product(7, "Croissant", 12, LocalDate.now().minusDays(1), BoycottStatus.CLEAR);
        ProductDto dto = mapper.toDto(expired);
        assertThat(dto.expirationStatus()).isEqualTo(ExpirationStatus.EXPIRED);
        assertThat(dto.availableForSale()).isFalse();
        assertThat(dto.pricingRestricted()).isTrue();
        Product coke = TestData.product(8, "Coca-Cola", 12, LocalDate.now().plusDays(90), BoycottStatus.RESTRICTED);
        assertThat(mapper.toDto(coke).pricingBlockReason()).isEqualTo("BOYCOTT_RESTRICTED");
    }
}
