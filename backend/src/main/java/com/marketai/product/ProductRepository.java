package com.marketai.product;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface ProductRepository extends JpaRepository<Product, Long>, JpaSpecificationExecutor<Product> {
    Optional<Product> findByBarcode(String barcode);

    boolean existsByBarcodeAndIdNot(String barcode, Long id);

    boolean existsByBarcode(String barcode);

    List<Product> findByActiveTrue();

    @Query("select p from Product p left join fetch p.inventory where p.active = true and p.expirationDate is not null "
            + "and p.expirationDate between :from and :to")
    List<Product> findExpiringBetween(@Param("from") LocalDate from, @Param("to") LocalDate to);

    @Query("select p from Product p left join fetch p.inventory i where p.active = true and p.expirationDate < :today "
            + "and i.quantity > 0")
    List<Product> findExpiredWithStock(@Param("today") LocalDate today);

    @Query("select p from Product p join fetch p.inventory i where p.active = true and i.quantity <= i.reorderLevel")
    List<Product> findLowStock();

    Optional<Product> findFirstByNormalizedNameAndBrand_NormalizedNameAndActiveTrue(String normalizedName,
                                                                                    String brandNormalized);

    Optional<Product> findFirstByNormalizedNameAndBrandIsNullAndActiveTrue(String normalizedName);
}
