package com.marketai.boycott;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface BoycottBrandRepository extends JpaRepository<BoycottBrand, Long> {
    Optional<BoycottBrand> findByNormalizedName(String normalizedName);

    @Query("select distinct b from BoycottBrand b left join fetch b.aliases order by b.brandName")
    List<BoycottBrand> findAllWithAliases();
}
