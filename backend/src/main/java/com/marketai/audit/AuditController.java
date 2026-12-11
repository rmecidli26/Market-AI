package com.marketai.audit;

import com.marketai.common.PageResponse;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/audit")
@PreAuthorize("hasRole('ADMIN')")
public class AuditController {
    private final AuditLogRepository repo;

    public AuditController(AuditLogRepository repo) {
        this.repo = repo;
    }

    @GetMapping
    public PageResponse<AuditLog> list(@RequestParam(defaultValue = "0") int page,
                                       @RequestParam(defaultValue = "50") int size,
                                       @RequestParam(required = false) String entityType) {
        var pr = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200));
        var result = entityType == null ? repo.findAllByOrderByCreatedAtDesc(pr)
                : repo.findByEntityTypeOrderByCreatedAtDesc(entityType, pr);
        return PageResponse.of(result, a -> a);
    }
}
