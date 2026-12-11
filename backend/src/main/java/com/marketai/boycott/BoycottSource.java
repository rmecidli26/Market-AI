package com.marketai.boycott;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "boycott_sources")
@Getter
@Setter
public class BoycottSource {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private String title;
    @Column(nullable = false, unique = true)
    private String url;
    @Column(nullable = false)
    private String publisher;
    @Enumerated(EnumType.STRING)
    @Column(name = "source_type", nullable = false)
    private SourceType sourceType;
    @Column(name = "published_date")
    private LocalDate publishedDate;
    @Column(name = "accessed_date", nullable = false)
    private LocalDate accessedDate;
    private String notes;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
