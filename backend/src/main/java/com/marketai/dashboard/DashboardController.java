package com.marketai.dashboard;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {
    private final DashboardService service;

    public DashboardController(DashboardService service) {
        this.service = service;
    }

    @GetMapping
    public Map<String, Object> dashboard() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("summary", service.summary());
        out.put("atRisk", service.atRiskProducts(10));
        out.put("recommendations", service.pendingRecommendations(5));
        out.put("dailySales", service.dailySales(30));
        out.put("inventoryDistribution", service.inventoryDistribution());
        out.put("expirationRisk", service.expirationRisk());
        return out;
    }

    @GetMapping("/analytics")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public Map<String, Object> analytics(@RequestParam(defaultValue = "12") int months) {
        int m = Math.min(Math.max(months, 1), 36);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("weeklySales", service.periodSales("week", 16));
        out.put("monthlySales", service.periodSales("month", m));
        out.put("demandTrend", service.categoryDemandTrend(16));
        out.put("revenueDiscount", service.revenueBeforeAfterDiscount(m));
        out.put("foodWaste", service.foodWaste(m));
        out.put("dailySales", service.dailySales(90));
        return out;
    }

    @GetMapping("/at-risk")
    public List<Map<String, Object>> atRisk(@RequestParam(defaultValue = "50") int limit) {
        return service.atRiskProducts(Math.min(Math.max(limit, 1), 500));
    }
}
