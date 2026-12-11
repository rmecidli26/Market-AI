package com.marketai.boycott;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "boycott_brand_relationships")
@Getter
@Setter
public class BoycottRelationship {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @JsonIgnore
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "boycott_brand_id")
    private BoycottBrand brand;
    @Column(name = "related_name", nullable = false)
    private String relatedName;
    @Column(name = "normalized_related", nullable = false)
    private String normalizedRelated;
    @Enumerated(EnumType.STRING)
    @Column(name = "relationship_type", nullable = false)
    private RelationshipType relationshipType;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "source_id")
    private BoycottSource source;
    private String notes;
}
