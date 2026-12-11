package com.marketai.boycott;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "boycott_brands")
@Getter
@Setter
public class BoycottBrand {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "brand_name", nullable = false)
    private String brandName;
    @Column(name = "normalized_name", nullable = false, unique = true)
    private String normalizedName;
    @Column(name = "parent_company")
    private String parentCompany;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private BoycottCategory category;
    @Column(nullable = false)
    private String reason;
    @Column(name = "evidence_note")
    private String evidenceNote;
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "primary_source_id")
    private BoycottSource primarySource;
    @Enumerated(EnumType.STRING)
    @Column(name = "verification_status", nullable = false)
    private VerificationStatus verificationStatus = VerificationStatus.PENDING_REVIEW;
    private boolean active = true;
    @Column(nullable = false)
    private String origin = "MANUAL";
    @Column(name = "date_verified")
    private LocalDate dateVerified;
    @Column(name = "verified_by")
    private Long verifiedBy;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(name = "last_updated", nullable = false)
    private Instant lastUpdated = Instant.now();

    @OneToMany(mappedBy = "brand", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<BoycottAlias> aliases = new ArrayList<>();

    @OneToMany(mappedBy = "brand", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<BoycottRelationship> relationships = new ArrayList<>();

    @OneToMany(mappedBy = "brand", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<BoycottBarcodePrefix> barcodePrefixes = new ArrayList<>();

    @ManyToMany
    @JoinTable(name = "boycott_brand_sources", joinColumns = @JoinColumn(name = "boycott_brand_id"),
            inverseJoinColumns = @JoinColumn(name = "source_id"))
    private Set<BoycottSource> sources = new LinkedHashSet<>();

    @PreUpdate
    void touch() {
        lastUpdated = Instant.now();
    }
}
