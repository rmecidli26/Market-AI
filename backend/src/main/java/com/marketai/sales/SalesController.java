package com.marketai.sales;

import com.marketai.common.ApiException;
import com.marketai.common.PageResponse;
import jakarta.validation.Valid;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/sales")
public class SalesController {
    private final SaleService service;
    private final SaleRepository repo;
    private final JdbcTemplate jdbc;

    private final ProductRepository products;

    public SalesController(SaleService service, SaleRepository repo, JdbcTemplate jdbc, ProductRepository products) {
        this.service = service;
        this.repo = repo;
        this.jdbc = jdbc;
        this.products = products;
    }

    public record ItemDto(Long productId, String productName, String boycottStatus, int quantity, BigDecimal unitPrice,
                          BigDecimal originalPrice, BigDecimal discountPct, BigDecimal lineTotal) {
    }

    public record SaleDto(Long id, String saleNumber, Instant soldAt, BigDecimal totalAmount, Long userId,
                          List<ItemDto> items) {
    }

    SaleDto toDto(Sale s) {
        return new SaleDto(s.getId(), s.getSaleNumber(), s.getSoldAt(), s.getTotalAmount(), s.getUserId(),
                s.getItems().stream().map(i -> {
                    var p = products.findById(i.getProductId());
                    return new ItemDto(i.getProductId(), p.map(Product::getName).orElse("#" + i.getProductId()),
                            p.map(x -> x.getBoycottStatus().name()).orElse("CLEAR"), i.getQuantity(), i.getUnitPrice(), i.getOriginalPrice(), i.getDiscountPct(), i.getLineTotal());
                }).toList());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER','STAFF')")
    @Transactional
    public SaleDto record(@Valid @RequestBody SaleService.SaleRequest req) {
        return toDto(service.record(req));
    }

    @GetMapping
    @Transactional(readOnly = true)
    public PageResponse<SaleDto> list(@RequestParam(required = false) LocalDate from,
                                   @RequestParam(required = false) LocalDate to,
                                   @RequestParam(defaultValue = "0") int page,
                                   @RequestParam(defaultValue = "20") int size) {
        ZoneId z = ZoneId.systemDefault();
        Instant f = (from == null ? LocalDate.now().minusDays(30) : from).atStartOfDay(z).toInstant();
        Instant t = (to == null ? LocalDate.now() : to).plusDays(1).atStartOfDay(z).toInstant();
        return PageResponse.of(repo.findBySoldAtBetweenOrderBySoldAtDesc(f, t,
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100))), this::toDto);
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public SaleDto get(@PathVariable long id) {
        return toDto(repo.findById(id).orElseThrow(() -> ApiException.notFound("Sale")));
    }

    /** Daily history for one product (historical_sales). */
    @GetMapping("/history/{productId}")
    public List<Map<String, Object>> history(@PathVariable long productId,
                                             @RequestParam(defaultValue = "90") int days) {
        return jdbc.queryForList("SELECT sale_date AS date, quantity_sold AS quantity, avg_selling_price AS price, "
                        + "discount_pct AS \"discountPct\", revenue, is_synthetic AS synthetic FROM historical_sales "
                        + "WHERE product_id = ? AND sale_date >= ? ORDER BY sale_date", productId,
                LocalDate.now().minusDays(Math.min(Math.max(days, 1), 730)));
    }
}
