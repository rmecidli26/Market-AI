package com.marketai.boycott;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface BoycottSourceRepository extends JpaRepository<BoycottSource, Long> {
    Optional<BoycottSource> findByUrl(String url);
}
