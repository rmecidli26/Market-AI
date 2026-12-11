package com.marketai.boycott;

import com.marketai.settings.SettingsService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/boycott")
public class BoycottController {
    private final BoycottService service;
    private final BoycottUpdateService updates;
    private final BoycottMatchingService matching;
    private final SettingsService settings;

    public BoycottController(BoycottService service, BoycottUpdateService updates, BoycottMatchingService matching,
                             SettingsService settings) {
        this.service = service;
        this.updates = updates;
        this.matching = matching;
        this.settings = settings;
    }

    public record StatusRequest(@NotNull VerificationStatus status) {
    }

    public record DecisionRequest(boolean confirm) {
    }

    public record CheckRequest(String brand, String productName, String barcode) {
    }

    @GetMapping("/brands")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public List<BoycottService.BrandDto> list() {
        return service.list();
    }

    @GetMapping("/brands/{id}")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public BoycottService.BrandDto get(@PathVariable long id) {
        return service.get(id);
    }

    @PostMapping("/brands")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    public BoycottService.BrandDto create(@Valid @RequestBody BoycottService.BrandRequest req) {
        return service.create(req);
    }

    @PutMapping("/brands/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public BoycottService.BrandDto update(@PathVariable long id, @Valid @RequestBody BoycottService.BrandRequest req) {
        return service.update(id, req);
    }

    @PatchMapping("/brands/{id}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public BoycottService.BrandDto status(@PathVariable long id, @Valid @RequestBody StatusRequest req) {
        return service.setStatus(id, req.status());
    }

    @DeleteMapping("/brands/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('ADMIN')")
    public void delete(@PathVariable long id) {
        service.delete(id);
    }

    @GetMapping("/sources")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public List<BoycottService.SourceDto> sources() {
        return service.sources();
    }

    @PostMapping("/sources")
    @PreAuthorize("hasRole('ADMIN')")
    public BoycottService.SourceDto createSource(@Valid @RequestBody BoycottService.SourceRequest req) {
        return service.createSource(req);
    }

    @GetMapping("/reviews")
    @PreAuthorize("hasRole('ADMIN')")
    public List<BoycottService.ReviewDto> reviews() {
        return service.pendingReviews();
    }

    @PostMapping("/reviews/{id}/decision")
    @PreAuthorize("hasRole('ADMIN')")
    public void decide(@PathVariable long id, @RequestBody DecisionRequest req) {
        service.decideReview(id, req.confirm());
    }

    @DeleteMapping("/overrides/{productId}")
    @PreAuthorize("hasRole('ADMIN')")
    public void clearOverride(@PathVariable long productId) {
        service.clearOverride(productId);
    }

    @PostMapping("/check")
    public Map<String, Object> check(@RequestBody CheckRequest req) {
        var r = matching.preview(matching.matcher(), req.brand(), req.productName(), req.barcode());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", r.status());
        out.put("reason", r.reason());
        out.put("matchType", r.match() == null ? null : r.match().matchType());
        out.put("boycottBrand", r.match() == null ? null : r.match().entry().name());
        out.put("category", r.match() == null ? null : r.match().entry().category());
        return out;
    }

    @PostMapping("/reevaluate")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<BoycottStatus, Long> reevaluate() {
        return matching.reevaluateAll();
    }

    @GetMapping("/feeds")
    @PreAuthorize("hasRole('ADMIN')")
    public List<Map<String, Object>> feeds() {
        return updates.providerStatus();
    }

    @PostMapping("/feeds/refresh")
    @PreAuthorize("hasRole('ADMIN')")
    public List<BoycottUpdateService.ProviderResult> refresh() {
        return updates.refresh();
    }

    @GetMapping("/policy")
    public Map<String, Object> policy() {
        return Map.of("restrictedCategories", settings.restrictedBoycottCategories(),
                "blockUnderReview", settings.getBool("boycott.block_under_review"),
                "allCategories", Arrays.stream(BoycottCategory.values()).map(Enum::name).toList());
    }
}
