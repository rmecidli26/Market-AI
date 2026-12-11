package com.marketai.pricing;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PriceRecommendationRepository extends JpaRepository<PriceRecommendation, Long> {
    List<PriceRecommendation> findByStatusInOrderByCreatedAtDesc(Collection<PriceRecommendation.Status> statuses);

    Optional<PriceRecommendation> findFirstByProduct_IdAndStatus(Long productId, PriceRecommendation.Status status);

    List<PriceRecommendation> findTop100ByOrderByCreatedAtDesc();

    long countByStatus(PriceRecommendation.Status status);
}
