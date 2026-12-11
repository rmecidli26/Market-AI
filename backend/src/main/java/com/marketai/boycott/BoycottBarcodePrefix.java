package com.marketai.boycott;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

/** GS1 company prefix. Only added by an administrator with a verifiable registry source. */
@Entity
@Table(name = "boycott_barcode_prefixes")
@Getter
@Setter
public class BoycottBarcodePrefix {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @JsonIgnore
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "boycott_brand_id")
    private BoycottBrand brand;
    @Column(nullable = false, unique = true)
    private String prefix;
    @Column(name = "verified_source", nullable = false)
    private String verifiedSource;
}
