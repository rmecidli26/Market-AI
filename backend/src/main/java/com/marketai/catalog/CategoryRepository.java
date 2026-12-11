package com.marketai.catalog;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CategoryRepository extends JpaRepository<Category, Long> {
    Optional<Category> findByNameIgnoreCase(String name);

    Optional<Category> findByNameAzIgnoreCase(String nameAz);

    List<Category> findAllByOrderByNameAsc();
}
