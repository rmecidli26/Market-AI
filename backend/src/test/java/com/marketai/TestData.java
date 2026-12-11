package com.marketai;

import com.marketai.boycott.BoycottStatus;
import com.marketai.catalog.Category;
import com.marketai.config.AppProperties;
import com.marketai.inventory.Inventory;
import com.marketai.product.Product;
import com.marketai.user.Role;
import com.marketai.user.RoleName;
import com.marketai.user.User;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Small builders for unit tests. */
public final class TestData {
    private TestData() {
    }

    public static AppProperties props(boolean exposeReset) {
        return new AppProperties(new AppProperties.Jwt("test-secret-test-secret-test-secret-123456", 60),
                new AppProperties.Cors(List.of("http://localhost")), "http://localhost:3000",
                new AppProperties.Auth(true, exposeReset, "no-reply@test"),
                new AppProperties.Ml("http://localhost:1", "", 5, false),
                new AppProperties.Demo(false, null, null, null, null, null, null), "build/test-uploads",
                new AppProperties.Boycott(null, null), new AppProperties.Competitor(null));
    }

    public static User user(long id, RoleName role) {
        Role r = new Role();
        r.setName(role);
        User u = new User();
        u.setId(id);
        u.setEmail(role.name().toLowerCase() + "@test");
        u.setFullName(role.name());
        u.setRole(r);
        u.setPasswordHash("x");
        return u;
    }

    public static Product product(long id, String name, int stock, LocalDate expiry, BoycottStatus boycott) {
        Category c = new Category();
        c.setId(1L);
        c.setName("Dairy");
        c.setNameAz("Süd məhsulları");
        c.setDefaultElasticity(new BigDecimal("1.8"));
        Product p = new Product();
        p.setId(id);
        p.setName(name);
        p.setNormalizedName(name.toLowerCase());
        p.setCategory(c);
        p.setCostPrice(new BigDecimal("1.30"));
        p.setOriginalPrice(new BigDecimal("2.00"));
        p.setCurrentPrice(new BigDecimal("2.00"));
        p.setExpirationDate(expiry);
        p.setBoycottStatus(boycott);
        p.setUnit("L");
        p.setPackageSize(BigDecimal.ONE);
        Inventory inv = new Inventory();
        inv.setProduct(p);
        inv.setQuantity(stock);
        inv.setReorderLevel(5);
        p.setInventory(inv);
        return p;
    }
}
