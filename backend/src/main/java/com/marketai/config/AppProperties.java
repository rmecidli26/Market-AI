package com.marketai.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Jwt jwt, Cors cors, String frontendUrl, Auth auth, Ml ml, Demo demo, String uploadsDir,
                            Boycott boycott, Competitor competitor) {
    public record Jwt(String secret, long expirationMinutes) {
    }

    public record Cors(List<String> allowedOrigins) {
    }

    public record Auth(boolean registrationEnabled, boolean exposeResetToken, String mailFrom) {
    }

    public record Ml(String baseUrl, String internalApiKey, int timeoutSeconds, boolean autoTrainOnStartup) {
    }

    public record Demo(boolean enabled, String adminEmail, String adminPassword, String managerEmail,
                       String managerPassword, String staffEmail, String staffPassword) {
    }

    public record Boycott(String feedUrl, String feedToken) {
    }

    public record Competitor(String feeds) {
    }
}
