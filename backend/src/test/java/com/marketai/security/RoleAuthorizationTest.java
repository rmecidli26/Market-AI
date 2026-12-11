package com.marketai.security;

import com.marketai.TestData;
import com.marketai.competitor.CompetitorService;
import com.marketai.config.AppProperties;
import com.marketai.pricing.PriceHistoryRepository;
import com.marketai.pricing.PriceRecommendationRepository;
import com.marketai.pricing.RecommendationController;
import com.marketai.pricing.RecommendationService;
import com.marketai.product.ImageStorage;
import com.marketai.product.ProductController;
import com.marketai.product.ProductService;
import com.marketai.user.RoleName;
import com.marketai.user.User;
import com.marketai.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {RecommendationController.class, ProductController.class})
@Import({SecurityConfig.class, JwtService.class, JwtAuthFilter.class})
@EnableConfigurationProperties(AppProperties.class)
@TestPropertySource(properties = {
        "app.jwt.secret=test-secret-test-secret-test-secret-123456",
        "app.jwt.expiration-minutes=60",
        "app.cors.allowed-origins=http://localhost"})
class RoleAuthorizationTest {
    @Autowired
    MockMvc mvc;
    @Autowired
    JwtService jwt;
    @MockBean
    UserRepository users;
    @MockBean
    RecommendationService recommendationService;
    @MockBean
    PriceRecommendationRepository recommendationRepository;
    @MockBean
    ProductService productService;
    @MockBean
    ImageStorage imageStorage;
    @MockBean
    PriceHistoryRepository priceHistory;
    @MockBean
    CompetitorService competitors;

    String admin, manager, staff;

    @BeforeEach
    void tokens() {
        admin = token(1, RoleName.ADMIN);
        manager = token(2, RoleName.MANAGER);
        staff = token(3, RoleName.STAFF);
        when(recommendationRepository.findByStatusInOrderByCreatedAtDesc(anyList())).thenReturn(List.of());
    }

    String token(long id, RoleName role) {
        User u = TestData.user(id, role);
        u.setEnabled(true);
        when(users.findById(id)).thenReturn(Optional.of(u));
        return "Bearer " + jwt.issue(u);
    }

    @Test
    void unauthenticatedRequestsAreRejected() throws Exception {
        mvc.perform(get("/api/recommendations")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/recommendations").header("Authorization", "Bearer not-a-jwt")).andExpect(status().isUnauthorized());
    }

    @Test
    void onlyManagersAndAdminsSeeRecommendations() throws Exception {
        mvc.perform(get("/api/recommendations").header("Authorization", staff)).andExpect(status().isForbidden());
        mvc.perform(get("/api/recommendations").header("Authorization", manager)).andExpect(status().isOk());
        mvc.perform(get("/api/recommendations").header("Authorization", admin)).andExpect(status().isOk());
        mvc.perform(post("/api/recommendations/1/approve").header("Authorization", staff)).andExpect(status().isForbidden());
    }

    @Test
    void onlyAdminsDeleteProductsAndManageUsers() throws Exception {
        mvc.perform(delete("/api/products/5").header("Authorization", staff)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/products/5").header("Authorization", manager)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/products/5").header("Authorization", admin)).andExpect(status().isNoContent());
        mvc.perform(get("/api/users").header("Authorization", manager)).andExpect(status().isForbidden());
    }

    @Test
    void revokedTokensStopWorking() throws Exception {
        User u = TestData.user(4, RoleName.MANAGER);
        u.setEnabled(true);
        when(users.findById(4L)).thenReturn(Optional.of(u));
        String t = "Bearer " + jwt.issue(u);
        u.setTokenVersion(1); // e.g. after logout or password reset
        mvc.perform(get("/api/recommendations").header("Authorization", t)).andExpect(status().isUnauthorized());
    }

}
