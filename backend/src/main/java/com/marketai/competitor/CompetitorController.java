package com.marketai.competitor;

import com.marketai.common.PageResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/competitors")
@PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
public class CompetitorController {
    private final CompetitorService service;

    public CompetitorController(CompetitorService service) {
        this.service = service;
    }

    @GetMapping("/prices")
    public PageResponse<CompetitorService.PriceDto> list(@RequestParam(defaultValue = "0") int page,
                                                         @RequestParam(defaultValue = "50") int size) {
        return service.list(page, size);
    }

    @DeleteMapping("/prices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('ADMIN')")
    public void delete(@PathVariable long id) {
        service.delete(id);
    }

    @GetMapping("/providers")
    public List<Map<String, Object>> providers() {
        return service.providerStatus();
    }

    @PostMapping("/sync")
    public Map<String, Object> sync() {
        return service.sync();
    }
}
