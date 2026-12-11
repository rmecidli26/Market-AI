package com.marketai.product;

import com.marketai.boycott.BoycottStatus;
import com.marketai.common.PageResponse;
import com.marketai.competitor.CompetitorService;
import com.marketai.pricing.PriceHistory;
import com.marketai.pricing.PriceHistoryRepository;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/products")
public class ProductController {
    private final ProductService service;
    private final ImageStorage images;
    private final PriceHistoryRepository priceHistory;
    private final CompetitorService competitors;

    public ProductController(ProductService service, ImageStorage images, PriceHistoryRepository priceHistory,
                             CompetitorService competitors) {
        this.service = service;
        this.images = images;
        this.priceHistory = priceHistory;
        this.competitors = competitors;
    }

    @GetMapping
    public PageResponse<ProductDto> search(@RequestParam(required = false) String q,
                                           @RequestParam(required = false) Long categoryId,
                                           @RequestParam(required = false) ExpirationStatus expiration,
                                           @RequestParam(required = false) BoycottStatus boycottStatus,
                                           @RequestParam(defaultValue = "name") String sort,
                                           @RequestParam(defaultValue = "asc") String direction,
                                           @RequestParam(defaultValue = "0") int page,
                                           @RequestParam(defaultValue = "25") int size) {
        return service.search(new ProductService.Query(q, categoryId, expiration, boycottStatus, sort, direction, page, size));
    }

    @GetMapping("/{id}")
    public ProductDto get(@PathVariable long id) {
        return service.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('ADMIN','STAFF')")
    public ProductDto create(@Valid @RequestBody ProductRequest req) {
        return service.create(req);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN','STAFF')")
    public ProductDto update(@PathVariable long id, @Valid @RequestBody ProductRequest req) {
        return service.update(id, req);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('ADMIN')")
    public void delete(@PathVariable long id) {
        service.delete(id);
    }

    @PostMapping(value = "/{id}/image", consumes = "multipart/form-data")
    @PreAuthorize("hasAnyRole('ADMIN','STAFF')")
    public ProductDto uploadImage(@PathVariable long id, @RequestParam("file") MultipartFile file) {
        service.find(id); // 404 before storing anything
        return service.setImage(id, images.store(file));
    }

    @GetMapping("/{id}/price-history")
    public List<PriceHistory> priceHistory(@PathVariable long id) {
        return priceHistory.findByProductIdOrderByChangedAtDesc(id);
    }

    @GetMapping("/{id}/competitors")
    @Transactional(readOnly = true)
    public CompetitorService.Comparison competitors(@PathVariable long id) {
        return competitors.compare(service.find(id));
    }
}
