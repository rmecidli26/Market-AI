package com.marketai.product;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;

public record ProductRequest(
        @NotBlank @Size(max = 200) String name,
        @Size(max = 150) String brand,
        @Size(max = 200) String parentCompany,
        @NotNull Long categoryId,
        @Size(max = 200) String supplierName,
        @Pattern(regexp = "^$|^[0-9]{6,14}$", message = "barcode must be 6-14 digits") String barcode,
        @Size(max = 2000) String description,
        @DecimalMin(value = "0.001") @Digits(integer = 7, fraction = 3) BigDecimal packageSize,
        @Pattern(regexp = "PCS|KG|G|L|ML") String unit,
        @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal costPrice,
        @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal originalPrice,
        @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal currentPrice,
        @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal minPrice,
        LocalDate expirationDate,
        @Size(max = 500) @Pattern(regexp = "^$|^(https?://|/api/files/).+") String imageUrl,
        @Min(0) @Max(10_000_000) Integer initialStock,
        @Min(0) @Max(10_000_000) Integer reorderLevel) {
}
