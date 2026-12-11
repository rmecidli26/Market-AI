package com.marketai.catalog;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;

@RestController
@RequestMapping("/api/catalog")
public class CatalogController {
    private final CategoryRepository categories;
    private final BrandRepository brands;
    private final SupplierRepository suppliers;
    private final CatalogService catalog;

    public CatalogController(CategoryRepository categories, BrandRepository brands, SupplierRepository suppliers,
                             CatalogService catalog) {
        this.categories = categories;
        this.brands = brands;
        this.suppliers = suppliers;
        this.catalog = catalog;
    }

    public record CategoryRequest(@NotBlank @Size(max = 100) String name, @NotBlank @Size(max = 100) String nameAz,
                                  boolean perishable, @DecimalMin("0") @DecimalMax("10") BigDecimal defaultElasticity) {
    }

    public record SupplierRequest(@NotBlank @Size(max = 200) String name, @Email String contactEmail,
                                  @Size(max = 40) String phone) {
    }

    @GetMapping("/categories")
    public List<Category> categories() {
        return categories.findAllByOrderByNameAsc();
    }

    @PostMapping("/categories")
    @PreAuthorize("hasRole('ADMIN')")
    public Category createCategory(@Valid @RequestBody CategoryRequest r) {
        Category c = new Category();
        c.setName(r.name().strip());
        c.setNameAz(r.nameAz().strip());
        c.setPerishable(r.perishable());
        if (r.defaultElasticity() != null) c.setDefaultElasticity(r.defaultElasticity());
        return categories.save(c);
    }

    @GetMapping("/brands")
    public List<Brand> brands() {
        return brands.findAllByOrderByNameAsc();
    }

    @GetMapping("/suppliers")
    public List<Supplier> suppliers() {
        return suppliers.findAllByOrderByNameAsc();
    }

    @PostMapping("/suppliers")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER','STAFF')")
    public Supplier createSupplier(@Valid @RequestBody SupplierRequest r) {
        Supplier s = catalog.findOrCreateSupplier(r.name());
        s.setContactEmail(r.contactEmail());
        s.setPhone(r.phone());
        return suppliers.save(s);
    }
}
