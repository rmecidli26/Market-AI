package com.marketai.product;

import com.marketai.audit.AuditService;
import com.marketai.boycott.BoycottMatchingService;
import com.marketai.catalog.CatalogService;
import com.marketai.catalog.Category;
import com.marketai.catalog.CategoryRepository;
import com.marketai.common.ApiException;
import com.marketai.common.PageResponse;
import com.marketai.common.TextNormalizer;
import com.marketai.inventory.InventoryService;
import com.marketai.inventory.InventoryTransaction;
import com.marketai.pricing.PriceHistory;
import com.marketai.pricing.PriceHistoryRepository;
import com.marketai.pricing.PricingGuard;
import com.marketai.boycott.BoycottStatus;
import com.marketai.security.CurrentUser;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

@Service
public class ProductService {
    private static final Set<String> SORTABLE = Set.of("name", "expirationDate", "currentPrice", "createdAt",
            "inventory.quantity");

    private final ProductRepository products;
    private final CategoryRepository categories;
    private final CatalogService catalog;
    private final InventoryService inventory;
    private final BoycottMatchingService boycott;
    private final PriceHistoryRepository priceHistory;
    private final ProductMapper mapper;
    private final AuditService audit;

    public ProductService(ProductRepository products, CategoryRepository categories, CatalogService catalog,
                          InventoryService inventory, BoycottMatchingService boycott,
                          PriceHistoryRepository priceHistory, ProductMapper mapper, AuditService audit) {
        this.products = products;
        this.categories = categories;
        this.catalog = catalog;
        this.inventory = inventory;
        this.boycott = boycott;
        this.priceHistory = priceHistory;
        this.mapper = mapper;
        this.audit = audit;
    }

    public record Query(String q, Long categoryId, ExpirationStatus expiration, BoycottStatus boycottStatus,
                        String sort, String direction, int page, int size) {
    }

    @Transactional(readOnly = true)
    public PageResponse<ProductDto> search(Query query) {
        var t = mapper.thresholds();
        LocalDate today = LocalDate.now();
        Specification<Product> spec = Specification.where(ProductSpecifications.active())
                .and(ProductSpecifications.search(query.q()))
                .and(ProductSpecifications.category(query.categoryId()))
                .and(ProductSpecifications.boycott(query.boycottStatus()))
                .and(ProductSpecifications.expiration(query.expiration(), today, t.critical(), t.soon()));
        String sortField = query.sort() != null && SORTABLE.contains(query.sort()) ? query.sort() : "name";
        Sort.Direction dir = "desc".equalsIgnoreCase(query.direction()) ? Sort.Direction.DESC : Sort.Direction.ASC;
        Sort sort = Sort.by(new Sort.Order(dir, sortField).nullsLast());
        var page = products.findAll(spec, PageRequest.of(Math.max(query.page(), 0),
                Math.min(Math.max(query.size(), 1), 200), sort));
        return PageResponse.of(page, p -> mapper.toDto(p, t, today));
    }

    @Transactional(readOnly = true)
    public ProductDto get(long id) {
        return mapper.toDto(find(id));
    }

    public Product find(long id) {
        return products.findById(id).orElseThrow(() -> ApiException.notFound("Product"));
    }

    @Transactional
    public ProductDto create(ProductRequest r) {
        if (r.expirationDate() != null && r.expirationDate().isBefore(LocalDate.now())) {
            throw ApiException.badRequest("ALREADY_EXPIRED", "Expiration date is in the past");
        }
        String barcode = blankToNull(r.barcode());
        if (barcode != null && products.existsByBarcode(barcode)) {
            throw ApiException.conflict("DUPLICATE_BARCODE", "A product with this barcode already exists");
        }
        Product p = new Product();
        fill(p, r);
        p.setCreatedBy(CurrentUser.idOrNull());
        products.save(p);
        inventory.createFor(p, r.initialStock() == null ? 0 : r.initialStock(),
                r.reorderLevel() == null ? 10 : r.reorderLevel(), InventoryTransaction.Type.INCOMING, "PRODUCT-CREATE");
        boycott.evaluate(p);
        enforceManualPrice(p, p.getOriginalPrice(), p.getCurrentPrice());
        audit.log("PRODUCT_CREATED", "PRODUCT", p.getId(), Map.of("name", p.getName()));
        return mapper.toDto(p);
    }

    @Transactional
    public ProductDto update(long id, ProductRequest r) {
        Product p = find(id);
        String barcode = blankToNull(r.barcode());
        if (barcode != null && products.existsByBarcodeAndIdNot(barcode, id)) {
            throw ApiException.conflict("DUPLICATE_BARCODE", "A product with this barcode already exists");
        }
        if (r.expirationDate() != null && r.expirationDate().isBefore(LocalDate.now())
                && !r.expirationDate().equals(p.getExpirationDate())) {
            throw ApiException.badRequest("ALREADY_EXPIRED", "Expiration date is in the past");
        }
        BigDecimal oldPrice = p.getCurrentPrice();
        Map<String, Object> changes = new LinkedHashMap<>();
        changes.put("oldPrice", oldPrice);
        fill(p, r);
        boycott.evaluate(p);
        enforceManualPrice(p, p.getOriginalPrice(), p.getCurrentPrice());
        if (r.reorderLevel() != null) inventory.setReorderLevel(id, r.reorderLevel());
        if (oldPrice.compareTo(p.getCurrentPrice()) != 0) {
            PriceHistory h = new PriceHistory();
            h.setProductId(id);
            h.setOldPrice(oldPrice);
            h.setNewPrice(p.getCurrentPrice());
            h.setDiscountPct(discountPct(p.getOriginalPrice(), p.getCurrentPrice()));
            h.setReason("MANUAL");
            h.setChangedBy(CurrentUser.idOrNull());
            priceHistory.save(h);
        }
        changes.put("newPrice", p.getCurrentPrice());
        audit.log("PRODUCT_UPDATED", "PRODUCT", id, changes);
        return mapper.toDto(p);
    }

    /** Products are soft-deleted to preserve sales history integrity. */
    @Transactional
    public void delete(long id) {
        Product p = find(id);
        p.setActive(false);
        if (p.getBarcode() != null) p.setBarcode(null); // free the barcode for re-use
        products.save(p);
        audit.log("PRODUCT_DELETED", "PRODUCT", id, Map.of("name", p.getName()));
    }

    @Transactional
    public ProductDto setImage(long id, String url) {
        Product p = find(id);
        p.setImageUrl(url);
        products.save(p);
        return mapper.toDto(p);
    }

    /** Discounts (current < original) are not allowed on expired or boycott-restricted products. */
    void enforceManualPrice(Product p, BigDecimal original, BigDecimal current) {
        if (current.compareTo(original) < 0) {
            var block = PricingGuard.checkManualDiscount(LocalDate.now(), p.getExpirationDate(), p.getBoycottStatus(),
                    mapper.thresholds().blockUnderReview());
            if (block.isPresent()) {
                throw new ApiException(HttpStatus.CONFLICT, "PRICING_RESTRICTED",
                        "Discounts are not allowed for this product: " + block.get());
            }
        }
    }

    private void fill(Product p, ProductRequest r) {
        Category c = categories.findById(r.categoryId()).orElseThrow(() -> ApiException.badRequest("INVALID_CATEGORY",
                "Unknown category"));
        String name = TextNormalizer.cleanDisplay(r.name());
        p.setName(name);
        p.setNormalizedName(TextNormalizer.normalize(name));
        p.setBrand(catalog.findOrCreateBrand(r.brand(), r.parentCompany()));
        p.setCategory(c);
        p.setSupplier(catalog.findOrCreateSupplier(r.supplierName()));
        p.setBarcode(blankToNull(r.barcode()));
        p.setDescription(r.description());
        p.setPackageSize(r.packageSize());
        p.setUnit(r.unit() == null ? "PCS" : r.unit());
        p.setCostPrice(r.costPrice());
        p.setOriginalPrice(r.originalPrice());
        p.setCurrentPrice(r.currentPrice() == null ? r.originalPrice() : r.currentPrice());
        p.setMinPrice(r.minPrice());
        p.setExpirationDate(r.expirationDate());
        if (r.imageUrl() != null) p.setImageUrl(blankToNull(r.imageUrl()));
    }

    static BigDecimal discountPct(BigDecimal original, BigDecimal current) {
        if (original.signum() == 0 || current.compareTo(original) >= 0) return BigDecimal.ZERO;
        return BigDecimal.ONE.subtract(current.divide(original, 4, java.math.RoundingMode.HALF_UP))
                .multiply(BigDecimal.valueOf(100)).setScale(2, java.math.RoundingMode.HALF_UP);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }
}
