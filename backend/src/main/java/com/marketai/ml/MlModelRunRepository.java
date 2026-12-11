package com.marketai.ml;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface MlModelRunRepository extends JpaRepository<MlModelRun, Long> {
    List<MlModelRun> findAllByOrderByTrainedAtDesc();

    Optional<MlModelRun> findFirstByActiveTrueOrderByTrainedAtDesc();

    @Modifying
    @Query("update MlModelRun m set m.active = false where m.active = true")
    void deactivateAll();
}
