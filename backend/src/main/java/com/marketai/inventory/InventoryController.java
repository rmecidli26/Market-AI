package com.marketai.inventory;

import com.marketai.common.PageResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/inventory")
public class InventoryController {
    private final InventoryService service;
    private final InventoryTransactionRepository transactions;

    public InventoryController(InventoryService service, InventoryTransactionRepository transactions) {
        this.service = service;
        this.transactions = transactions;
    }

    public record IncomingRequest(@Min(1) @Max(10_000_000) int quantity,
                                  @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal unitCost,
                                  @Size(max = 100) String reference, LocalDate expirationDate) {
    }

    public record AdjustRequest(@Min(0) @Max(10_000_000) int newQuantity, @Size(max = 500) String note) {
    }

    @PostMapping("/{productId}/incoming")
    @PreAuthorize("hasAnyRole('ADMIN','STAFF')")
    public InventoryTransaction incoming(@PathVariable long productId, @Valid @RequestBody IncomingRequest r) {
        return service.receive(productId, r.quantity(), r.unitCost(), r.reference(), r.expirationDate());
    }

    @PostMapping("/{productId}/adjust")
    @PreAuthorize("hasAnyRole('ADMIN','STAFF')")
    public InventoryTransaction adjust(@PathVariable long productId, @Valid @RequestBody AdjustRequest r) {
        return service.adjust(productId, r.newQuantity(), r.note());
    }

    @PostMapping("/{productId}/write-off-expired")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER','STAFF')")
    public InventoryTransaction writeOff(@PathVariable long productId) {
        return service.writeOffExpired(productId);
    }

    @GetMapping("/{productId}/transactions")
    public PageResponse<InventoryTransaction> history(@PathVariable long productId,
                                                      @RequestParam(defaultValue = "0") int page,
                                                      @RequestParam(defaultValue = "50") int size) {
        return PageResponse.of(transactions.findByProductIdOrderByCreatedAtDesc(productId,
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200))), t -> t);
    }

    @GetMapping("/transactions")
    public PageResponse<InventoryTransaction> recent(@RequestParam(defaultValue = "0") int page,
                                                     @RequestParam(defaultValue = "50") int size) {
        return PageResponse.of(transactions.findAllByOrderByCreatedAtDesc(
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200))), t -> t);
    }
}
