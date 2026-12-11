package com.marketai.auth;

import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.config.AppProperties;
import com.marketai.security.JwtService;
import com.marketai.user.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;

@Service
public class AuthService {
    static final int MAX_FAILED = 5;
    static final Duration LOCK = Duration.ofMinutes(15);
    static final Duration RESET_TTL = Duration.ofMinutes(30);

    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final PasswordResetTokenRepository resetTokens;
    private final PasswordResetNotifier notifier;
    private final AppProperties props;
    private final AuditService audit;
    private final SecureRandom random = new SecureRandom();
    /** Hash checked for unknown e-mails so account existence cannot be detected by timing. */
    private final String dummyHash;

    public AuthService(UserRepository users, RoleRepository roles, PasswordEncoder encoder, JwtService jwt,
                       PasswordResetTokenRepository resetTokens, PasswordResetNotifier notifier, AppProperties props,
                       AuditService audit) {
        this.users = users;
        this.roles = roles;
        this.encoder = encoder;
        this.jwt = jwt;
        this.resetTokens = resetTokens;
        this.notifier = notifier;
        this.props = props;
        this.audit = audit;
        this.dummyHash = encoder.encode("timing-equaliser-" + System.nanoTime());
    }

    public record UserView(Long id, String email, String fullName, RoleName role, String preferredLanguage,
                           boolean enabled, Instant lastLoginAt, Instant createdAt) {
        public static UserView of(User u) {
            return new UserView(u.getId(), u.getEmail(), u.getFullName(), u.roleName(), u.getPreferredLanguage(),
                    u.isEnabled(), u.getLastLoginAt(), u.getCreatedAt());
        }
    }

    public record TokenResponse(String token, long expiresIn, UserView user) {
    }

    /** Minimum 8 characters with at least one letter and one digit. */
    public static void validatePassword(String pw) {
        if (pw == null || pw.length() < 8 || pw.length() > 128 || !pw.matches(".*[A-Za-z].*") || !pw.matches(".*\\d.*")) {
            throw ApiException.badRequest("WEAK_PASSWORD",
                    "Password must be 8-128 characters and contain at least one letter and one digit");
        }
    }

    @Transactional(noRollbackFor = BadCredentialsException.class)
    public TokenResponse login(String email, String password) {
        User u = users.findByEmailIgnoreCase(email.strip()).orElse(null);
        if (u == null) {
            encoder.matches(password, dummyHash);
            throw new BadCredentialsException("bad credentials");
        }
        if (u.getLockedUntil() != null && u.getLockedUntil().isAfter(Instant.now())) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "ACCOUNT_LOCKED",
                    "Too many failed attempts. Try again later.");
        }
        if (!encoder.matches(password, u.getPasswordHash())) {
            u.setFailedLogins(u.getFailedLogins() + 1);
            if (u.getFailedLogins() >= MAX_FAILED) {
                u.setLockedUntil(Instant.now().plus(LOCK));
                u.setFailedLogins(0);
            }
            users.save(u);
            audit.logAs(u.getId(), u.getEmail(), "LOGIN_FAILED", Map.of());
            throw new BadCredentialsException("bad credentials");
        }
        if (!u.isEnabled()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "ACCOUNT_DISABLED", "This account is disabled");
        }
        u.setFailedLogins(0);
        u.setLockedUntil(null);
        u.setLastLoginAt(Instant.now());
        users.save(u);
        audit.logAs(u.getId(), u.getEmail(), "LOGIN", Map.of());
        return new TokenResponse(jwt.issue(u), jwt.expirationSeconds(), UserView.of(u));
    }

    @Transactional
    public UserView register(String email, String fullName, String password, String language) {
        if (!props.auth().registrationEnabled()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "REGISTRATION_DISABLED", "Self registration is disabled");
        }
        validatePassword(password);
        String e = email.strip().toLowerCase();
        if (users.existsByEmailIgnoreCase(e)) {
            throw ApiException.conflict("EMAIL_TAKEN", "An account with this e-mail already exists");
        }
        User u = new User();
        u.setEmail(e);
        u.setFullName(fullName.strip());
        u.setPasswordHash(encoder.encode(password));
        // Self-registered accounts always get the least-privileged role; an admin can promote them.
        u.setRole(roles.findByName(RoleName.STAFF).orElseThrow());
        u.setPreferredLanguage("az".equals(language) ? "az" : "en");
        users.save(u);
        audit.logAs(u.getId(), u.getEmail(), "REGISTERED", Map.of("role", "STAFF"));
        return UserView.of(u);
    }

    @Transactional
    public void logout(long userId) {
        users.findById(userId).ifPresent(u -> {
            u.setTokenVersion(u.getTokenVersion() + 1); // revokes every issued token
            users.save(u);
            audit.logAs(u.getId(), u.getEmail(), "LOGOUT", Map.of());
        });
    }

    /** Always returns normally (no account enumeration). Returns the raw token only when explicitly enabled for demos. */
    @Transactional
    public String forgotPassword(String email) {
        User u = users.findByEmailIgnoreCase(email.strip()).orElse(null);
        if (u == null || !u.isEnabled()) return null;
        resetTokens.invalidateForUser(u.getId(), Instant.now());
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        PasswordResetToken t = new PasswordResetToken();
        t.setUserId(u.getId());
        t.setTokenHash(sha256(token));
        t.setExpiresAt(Instant.now().plus(RESET_TTL));
        resetTokens.save(t);
        notifier.send(u.getEmail(), token);
        audit.logAs(u.getId(), u.getEmail(), "PASSWORD_RESET_REQUESTED", Map.of());
        return props.auth().exposeResetToken() ? token : null;
    }

    @Transactional
    public void resetPassword(String token, String newPassword) {
        validatePassword(newPassword);
        PasswordResetToken t = resetTokens.findByTokenHash(sha256(token))
                .filter(x -> x.getUsedAt() == null && x.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> ApiException.badRequest("INVALID_RESET_TOKEN", "Reset link is invalid or expired"));
        User u = users.findById(t.getUserId()).orElseThrow(() -> ApiException.notFound("User"));
        u.setPasswordHash(encoder.encode(newPassword));
        u.setTokenVersion(u.getTokenVersion() + 1);
        u.setFailedLogins(0);
        u.setLockedUntil(null);
        users.save(u);
        t.setUsedAt(Instant.now());
        resetTokens.save(t);
        audit.logAs(u.getId(), u.getEmail(), "PASSWORD_RESET", Map.of());
    }

    @Transactional
    public void changePassword(long userId, String current, String next) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
        if (!encoder.matches(current, u.getPasswordHash())) throw new BadCredentialsException("bad credentials");
        validatePassword(next);
        u.setPasswordHash(encoder.encode(next));
        u.setTokenVersion(u.getTokenVersion() + 1);
        users.save(u);
        audit.logAs(u.getId(), u.getEmail(), "PASSWORD_CHANGED", Map.of());
    }

    static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
