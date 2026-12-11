package com.marketai.importexport;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ImportJobRepository extends JpaRepository<ImportJob, Long> {
    List<ImportJob> findTop50ByOrderByCreatedAtDesc();
}
