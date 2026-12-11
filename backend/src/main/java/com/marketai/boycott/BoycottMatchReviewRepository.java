package com.marketai.boycott;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface BoycottMatchReviewRepository extends JpaRepository<BoycottMatchReview, Long> {
    List<BoycottMatchReview> findByStatusOrderByCreatedAtDesc(BoycottMatchReview.Status status);

    Optional<BoycottMatchReview> findFirstByProductIdAndBoycottBrand_IdAndStatus(Long productId, Long brandId,
                                                                                  BoycottMatchReview.Status status);

    List<BoycottMatchReview> findByProductIdAndStatus(Long productId, BoycottMatchReview.Status status);
}
