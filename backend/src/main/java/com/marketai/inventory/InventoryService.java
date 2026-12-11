package com.marketai.inventory;

import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.security.CurrentUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Map;

@Service
public class InventoryService {
    private final InventoryRepository inventory;
    private final InventoryTransactionRepository transactions;
    private final ProductRepository products;
    private final AuditService audit;

    public InventoryService(InventoryRepository inventory, InventoryTransactionRepository transactions,
                            ProductRepository products, AuditService audit) {
        this.inventory = inventory;
        this.transactions = transactions;
        this.products = products;
        this.audit = audit;
    }

    @Transactional
    public Inventory createFor(Product p, int initialQty, int reorderLevel, InventoryTransaction.Type type, String ref) {
        Inventory inv = new Inventory();
        inv.setProduct(p);
        inv.setQuantity(0);
        inv.setReorderLevel(reorderLevel);
        inventory.save(inv);
        p.setInventory(inv);
        if (initialQty > 0) {
            change(inv, type, initialQty, p.getCostPrice(), ref, "Initial stock");
        }
        return inv;
    }

    /** Applies a stock delta under a row lock and records the transaction. Never lets stock go negative. */
    @Transactional
    public InventoryTransaction change(Long productId, InventoryTransaction.Type type, int delta, BigDecimal unitCost,
                                       String reference, String note) {
        Inventory inv = inventory.lockByProductId(productId).orElseThrow(() -> ApiException.notFound("Inventory"));
        return change(inv, type, delta, unitCost, reference, note);
    }

    private InventoryTransaction change(Inventory inv, InventoryTransaction.Type type, int delta, BigDecimal unitCost,
                                        String reference, String note) {
        int before = inv.getQuantity();
        int after = before + delta;
        if (after < 0) {
            throw ApiException.conflict("INSUFFICIENT_STOCK", "Not enough stock (available " + before + ")");
        }
        inv.setQuantity(after);
        inventory.save(inv);
        InventoryTransaction t = new InventoryTransaction();
        t.setProductId(inv.getProduct().getId());
        t.setType(type);
        t.setQuantityChange(delta);
        t.setQuantityBefore(before);
        t.setQuantityAfter(after);
        t.setUnitCost(unitCost);
        t.setReference(reference);
        t.setNote(note);
        t.setUserId(CurrentUser.idOrNull());
        return transactions.save(t);
    }

    @Transactional
    public InventoryTransaction receive(Long productId, int quantity, BigDecimal unitCost, String reference,
                                        LocalDate newExpiration) {
        if (quantity <= 0) throw ApiException.badRequest("INVALID_QUANTITY", "Quantity must be positive");
        Product p = products.findById(productId).orElseThrow(() -> ApiException.notFound("Product"));
        if (newExpiration != null) {
            if (newExpiration.isBefore(LocalDate.now())) {
                throw ApiException.badRequest("ALREADY_EXPIRED", "Incoming stock cannot already be expired");
            }
            // Single-batch model: a new delivery carries the expiry date of the batch on the shelf.
            p.setExpirationDate(newExpiration);
            products.save(p);
        } else if (p.getExpirationDate() != null && p.getExpirationDate().isBefore(LocalDate.now())) {
            throw ApiException.badRequest("EXPIRATION_REQUIRED",
                    "This product is expired: provide the expiration date of the incoming batch");
        }
        InventoryTransaction t = change(productId, InventoryTransaction.Type.INCOMING, quantity,
                unitCost == null ? p.getCostPrice() : unitCost, reference, "Goods received");
        audit.log("STOCK_RECEIVED", "PRODUCT", productId, Map.of("quantity", quantity));
        return t;
    }

    @Transactional
    public InventoryTransaction adjust(Long productId, int newQuantity, String note) {
        if (newQuantity < 0) throw ApiException.badRequest("INVALID_QUANTITY", "Quantity cannot be negative");
        Inventory inv = inventory.lockByProductId(productId).orElseThrow(() -> ApiException.notFound("Inventory"));
        int delta = newQuantity - inv.getQuantity();
        InventoryTransaction t = change(inv, InventoryTransaction.Type.ADJUSTMENT, delta, null, null,
                note == null ? "Stock count adjustment" : note);
        audit.log("STOCK_ADJUSTED", "PRODUCT", productId, Map.of("delta", delta, "note", String.valueOf(note)));
        return t;
    }

    /** Removes expired stock from sale (records the loss for waste statistics). */
    @Transactional
    public InventoryTransaction writeOffExpired(Long productId) {
        Product p = products.findById(productId).orElseThrow(() -> ApiException.notFound("Product"));
        if (p.getExpirationDate() == null || !p.getExpirationDate().isBefore(LocalDate.now())) {
            throw ApiException.conflict("NOT_EXPIRED", "Only expired products can be written off as expired");
        }
        Inventory inv = inventory.lockByProductId(productId).orElseThrow(() -> ApiException.notFound("Inventory"));
        if (inv.getQuantity() == 0) throw ApiException.conflict("NO_STOCK", "Nothing to write off");
        InventoryTransaction t = change(inv, InventoryTransaction.Type.EXPIRED_WRITEOFF, -inv.getQuantity(),
                p.getCostPrice(), null, "Expired stock removed from sale");
        audit.log("EXPIRED_WRITEOFF", "PRODUCT", productId, Map.of("quantity", -t.getQuantityChange()));
        return t;
    }

    @Transactional
    public void setReorderLevel(Long productId, int level) {
        Inventory inv = inventory.findByProduct_Id(productId).orElseThrow(() -> ApiException.notFound("Inventory"));
        inv.setReorderLevel(Math.max(0, level));
        inventory.save(inv);
    }
}
