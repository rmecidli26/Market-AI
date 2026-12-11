package com.marketai.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.marketai.boycott.BoycottMatchingService;
import com.marketai.ml.MlClient;
import com.marketai.ml.MlModelService;
import com.marketai.notification.AlertScheduler;
import com.marketai.pricing.RecommendationService;
import com.marketai.user.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;


/**
 * Startup tasks: demo users (only when MARKETAI_DEMO_DATA=true, passwords from environment),
 * boycott evaluation of the catalogue, alert scan, and - in the background - first model training
 * and recommendation generation once the ML service is reachable.
 */
@Component
public class StartupRunner {
    private static final Logger log = LoggerFactory.getLogger(StartupRunner.class);

    private final AppProperties props;
    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder encoder;
    private final BoycottMatchingService boycott;
    private final AlertScheduler alerts;
    private final MlClient ml;
    private final MlModelService models;
    private final RecommendationService recommendations;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    @org.springframework.beans.factory.annotation.Value("${app.bootstrap-admin.email:}")
    private String bootstrapAdminEmail;
    @org.springframework.beans.factory.annotation.Value("${app.bootstrap-admin.password:}")
    private String bootstrapAdminPassword;

    public StartupRunner(AppProperties props, UserRepository users, RoleRepository roles, PasswordEncoder encoder,
                         BoycottMatchingService boycott, AlertScheduler alerts, MlClient ml, MlModelService models,
                         RecommendationService recommendations, JdbcTemplate jdbc, TransactionTemplate tx) {
        this.props = props;
        this.users = users;
        this.roles = roles;
        this.encoder = encoder;
        this.boycott = boycott;
        this.alerts = alerts;
        this.ml = ml;
        this.models = models;
        this.recommendations = recommendations;
        this.jdbc = jdbc;
        this.tx = tx;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        if (props.demo().enabled()) {
            tx.executeWithoutResult(s -> {
                demoUser(props.demo().adminEmail(), props.demo().adminPassword(), "Demo Administrator", RoleName.ADMIN);
                demoUser(props.demo().managerEmail(), props.demo().managerPassword(), "Demo Manager", RoleName.MANAGER);
                demoUser(props.demo().staffEmail(), props.demo().staffPassword(), "Demo Staff", RoleName.STAFF);
            });
        }
        if (users.countByRole_Name(RoleName.ADMIN) == 0) {
            if (bootstrapAdminEmail != null && !bootstrapAdminEmail.isBlank()) {
                tx.executeWithoutResult(s -> demoUser(bootstrapAdminEmail, bootstrapAdminPassword, "Administrator", RoleName.ADMIN));
            } else {
                log.warn("No administrator exists. Set BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD once (see README).");
            }
        }
        try {
            boycott.reevaluateAll();
            alerts.scan();
        } catch (Exception e) {
            log.error("Startup evaluation failed", e);
        }
        if (props.ml().autoTrainOnStartup()) {
            Thread t = new Thread(this::bootstrapMl, "ml-bootstrap");
            t.setDaemon(true);
            t.start();
        }
    }

    private void demoUser(String email, String password, String name, RoleName role) {
        if (email == null || email.isBlank() || users.existsByEmailIgnoreCase(email)) return;
        if (password == null || password.length() < 8) {
            log.warn("User {} not created: set a password of at least 8 characters in the environment (.env)", email);
            return;
        }
        User u = new User();
        u.setEmail(email.toLowerCase());
        u.setFullName(name);
        u.setPasswordHash(encoder.encode(password));
        u.setRole(roles.findByName(role).orElseThrow());
        users.save(u);
        log.info("Created demo {} account {}", role, email);
    }

    void bootstrapMl() {
        for (int attempt = 1; attempt <= 40; attempt++) {
            try {
                JsonNode info = ml.modelInfo();
                Long rows = jdbc.queryForObject("SELECT count(*) FROM historical_sales", Long.class);
                if (!info.path("trained").asBoolean(false) && rows != null && rows > 0) {
                    log.info("Training the first demand model on {} history rows...", rows);
                    JsonNode r = models.train();
                    if (r.path("trained").asBoolean(false)) {
                        log.info("Model {} trained ({}).", r.path("version").asText(), r.path("best_model").asText());
                    } else {
                        log.warn("Model not trained: {}", r.path("reason").asText());
                    }
                }
                Long pending = jdbc.queryForObject("SELECT count(*) FROM price_recommendations", Long.class);
                if (pending != null && pending == 0) {
                    var summary = recommendations.generate();
                    log.info("Initial recommendations: {}", summary);
                }
                return;
            } catch (Exception e) {
                log.info("ML service not ready yet (attempt {}): {}", attempt, e.getMessage());
                try {
                    Thread.sleep(15_000);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
    }

}
