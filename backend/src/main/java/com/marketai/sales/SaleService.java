package com.marketai.sales;

import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.inventory.InventoryService;
import com.marketai.inventory.InventoryTransaction;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@Service
public class SaleService {
    private final SaleRepository sales;
    private final ProductRepository products;
    private final InventoryService inventory;
    private final JdbcTemplate jdbc;
    private final AuditService audit;

    public SaleService(SaleRepository sales, ProductRepository products, InventoryService inventory,
                       JdbcTemplate jdbc, AuditService audit) {
        this.sales = sales;
        this.products = products;
        this.inventory = inventory;
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record ItemRequest(@NotNull Long productId, @Min(1) @Max(100_000) int quantity) {
    }

    public record SaleRequest(@NotEmpty @Size(max = 200) List<@Valid ItemRequest> items) {
    }

    @Transactional
    public Sale record(SaleRequest req) {
        LocalDate today = LocalDate.now(ZoneId.systemDefault());
        // Merge duplicate lines and lock rows in a stable order to avoid deadlocks.
        Map<Long, Integer> qty = new TreeMap<>();
        req.items().forEach(i -> qty.merge(i.productId(), i.quantity(), Integer::sum));

        Sale sale = new Sale();
        sale.setSaleNumber("S-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6));
        sale.setUserId(CurrentUser.idOrNull());
        BigDecimal total = BigDecimal.ZERO;
        for (var e : qty.entrySet()) {
            Product p = products.findById(e.getKey()).orElseThrow(() -> ApiException.notFound("Product " + e.getKey()));
            if (!p.isActive()) throw ApiException.conflict("PRODUCT_INACTIVE", p.getName() + " is not available");
            if (p.getExpirationDate() != null && p.getExpirationDate().isBefore(today)) {
                throw ApiException.conflict("PRODUCT_EXPIRED", p.getName() + " is expired and cannot be sold");
            }
            InventoryTransaction t = inventory.change(p.getId(), InventoryTransaction.Type.SALE, -e.getValue(),
                    p.getCostPrice(), sale.getSaleNumber(), null);
            SaleItem item = new SaleItem();
            item.setSale(sale);
            item.setProductId(p.getId());
            item.setQuantity(e.getValue());
            item.setUnitPrice(p.getCurrentPrice());
            item.setOriginalPrice(p.getOriginalPrice());
            BigDecimal disc = p.getCurrentPrice().compareTo(p.getOriginalPrice()) >= 0 ? BigDecimal.ZERO
                    : BigDecimal.ONE.subtract(p.getCurrentPrice().divide(p.getOriginalPrice(), 4, RoundingMode.HALF_UP))
                    .multiply(BigDecimal.valueOf(100)).setScale(2, RoundingMode.HALF_UP);
            item.setDiscountPct(disc);
            item.setLineTotal(p.getCurrentPrice().multiply(BigDecimal.valueOf(e.getValue())).setScale(2, RoundingMode.HALF_UP));
            item.setStockBefore(t.getQuantityBefore());
            item.setStockAfter(t.getQuantityAfter());
            sale.getItems().add(item);
            total = total.add(item.getLineTotal());
            upsertDaily(p, today, item);
        }
        sale.setTotalAmount(total);
        sales.save(sale);
        audit.log("SALE_RECORDED", "SALE", sale.getSaleNumber(), Map.of("total", total, "lines", qty.size()));
        return sale;
    }

    /** Keeps historical_sales (the ML training table) in sync with point-of-sale transactions. */
    private void upsertDaily(Product p, LocalDate day, SaleItem i) {
        Integer dte = p.getExpirationDate() == null ? null
                : (int) java.time.temporal.ChronoUnit.DAYS.between(day, p.getExpirationDate());
        jdbc.update("""
                INSERT INTO historical_sales (product_id, sale_date, quantity_sold, avg_selling_price, original_price,
                    discount_pct, revenue, stock_before, stock_after, days_to_expiry, is_synthetic)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false)
                ON CONFLICT (product_id, sale_date) DO UPDATE SET
                    quantity_sold = historical_sales.quantity_sold + EXCLUDED.quantity_sold,
                    revenue = historical_sales.revenue + EXCLUDED.revenue,
                    avg_selling_price = round((historical_sales.revenue + EXCLUDED.revenue)
                        / NULLIF(historical_sales.quantity_sold + EXCLUDED.quantity_sold, 0), 2),
                    discount_pct = GREATEST(0, round((1 - ((historical_sales.revenue + EXCLUDED.revenue)
                        / NULLIF(historical_sales.quantity_sold + EXCLUDED.quantity_sold, 0)) / EXCLUDED.original_price) * 100, 2)),
                    stock_after = EXCLUDED.stock_after,
                    days_to_expiry = EXCLUDED.days_to_expiry,
                    is_synthetic = false
                """, p.getId(), day, i.getQuantity(), i.getUnitPrice(), i.getOriginalPrice(), i.getDiscountPct(),
                i.getLineTotal(), i.getStockBefore(), i.getStockAfter(), dte);
    }
}
