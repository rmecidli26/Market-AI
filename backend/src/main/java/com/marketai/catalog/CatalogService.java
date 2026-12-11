package com.marketai.catalog;

import com.marketai.common.TextNormalizer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;

@Service
public class CatalogService {
    private final CategoryRepository categories;
    private final BrandRepository brands;
    private final SupplierRepository suppliers;

    public CatalogService(CategoryRepository categories, BrandRepository brands, SupplierRepository suppliers) {
        this.categories = categories;
        this.brands = brands;
        this.suppliers = suppliers;
    }

    /** Category by English or Azerbaijani name, or by normalised comparison as a last resort. */
    public Optional<Category> findCategory(String name) {
        if (name == null || name.isBlank()) return Optional.empty();
        String n = name.strip();
        return categories.findByNameIgnoreCase(n)
                .or(() -> categories.findByNameAzIgnoreCase(n))
                .or(() -> categories.findAll().stream()
                        .filter(c -> TextNormalizer.normalize(c.getName()).equals(TextNormalizer.normalize(n))
                                || TextNormalizer.normalize(c.getNameAz()).equals(TextNormalizer.normalize(n)))
                        .findFirst());
    }

    @Transactional
    public Brand findOrCreateBrand(String name, String parentCompany) {
        if (name == null || name.isBlank()) return null;
        String clean = TextNormalizer.cleanDisplay(name);
        String norm = TextNormalizer.normalize(clean);
        if (norm.isEmpty()) return null;
        Brand b = brands.findByNormalizedName(norm).orElseGet(() -> {
            Brand nb = new Brand();
            nb.setName(clean);
            nb.setNormalizedName(norm);
            return nb;
        });
        if (parentCompany != null && !parentCompany.isBlank()) {
            b.setParentCompany(TextNormalizer.cleanDisplay(parentCompany));
        }
        return brands.save(b);
    }

    @Transactional
    public Supplier findOrCreateSupplier(String name) {
        if (name == null || name.isBlank()) return null;
        String clean = TextNormalizer.cleanDisplay(name);
        return suppliers.findByNameIgnoreCase(clean).orElseGet(() -> {
            Supplier s = new Supplier();
            s.setName(clean);
            return suppliers.save(s);
        });
    }
}
