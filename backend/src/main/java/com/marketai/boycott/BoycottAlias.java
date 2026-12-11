package com.marketai.boycott;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "boycott_brand_aliases")
@Getter
@Setter
public class BoycottAlias {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @JsonIgnore
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "boycott_brand_id")
    private BoycottBrand brand;
    @Column(nullable = false)
    private String alias;
    @Column(name = "normalized_alias", nullable = false)
    private String normalizedAlias;
}
