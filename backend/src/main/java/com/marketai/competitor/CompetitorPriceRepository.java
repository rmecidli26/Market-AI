package com.marketai.competitor;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CompetitorPriceRepository extends JpaRepository<CompetitorPrice, Long> {
    List<CompetitorPrice> findByProductIdOrderByLastCheckedAtDesc(Long productId);

    Optional<CompetitorPrice> findFirstByRetailerNameIgnoreCaseAndNormalizedNameOrderByLastCheckedAtDesc(
            String retailer, String normalizedName);

    Page<CompetitorPrice> findAllByOrderByLastCheckedAtDesc(Pageable pageable);
}
