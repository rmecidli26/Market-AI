package com.marketai.sales;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;

public interface SaleRepository extends JpaRepository<Sale, Long> {
    Page<Sale> findBySoldAtBetweenOrderBySoldAtDesc(Instant from, Instant to, Pageable pageable);
}
