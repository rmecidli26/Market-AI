package com.marketai.ml;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface MlPredictionRepository extends JpaRepository<MlPrediction, Long> {
    @Modifying
    @Query("update MlPrediction m set m.superseded = true where m.productId = :pid and m.superseded = false "
            + "and m.actualTotalSales is null")
    int supersedeOpen(@Param("pid") Long productId);

    @Query("select m from MlPrediction m where m.superseded = false and m.actualTotalSales is null")
    List<MlPrediction> findOpen();
}
