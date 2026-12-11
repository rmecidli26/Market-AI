package com.marketai.auth;

import com.marketai.TestData;
import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.security.JwtService;
import com.marketai.user.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Instant;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class AuthServiceTest {
    UserRepository users = mock(UserRepository.class);
    RoleRepository roles = mock(RoleRepository.class);
    PasswordResetTokenRepository tokens = mock(PasswordResetTokenRepository.class);
    BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(4);
    JwtService jwt = new JwtService(TestData.props(true));
    AuthService auth;

    @BeforeEach
    void setUp() {
        auth = new AuthService(users, roles, encoder, jwt, tokens, mock(PasswordResetNotifier.class),
                TestData.props(true), mock(AuditService.class));
        Role staff = new Role();
        staff.setName(RoleName.STAFF);
        when(roles.findByName(RoleName.STAFF)).thenReturn(Optional.of(staff));
        when(users.save(any())).thenAnswer(i -> i.getArgument(0));
    }

    @Test
    void registrationCreatesHashedStaffAccount() {
        var view = auth.register("New@Example.com", "New User", "secret123", "az");
        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(users).save(saved.capture());
        assertThat(saved.getValue().getPasswordHash()).startsWith("$2").doesNotContain("secret123");
        assertThat(view.role()).isEqualTo(RoleName.STAFF);
        assertThat(view.email()).isEqualTo("new@example.com");
        assertThat(view.preferredLanguage()).isEqualTo("az");
    }

    @Test
    void weakPasswordsAndDuplicateEmailsAreRejected() {
        assertThatThrownBy(() -> auth.register("a@b.c", "A B", "short1", "en")).extracting("code").isEqualTo("WEAK_PASSWORD");
        assertThatThrownBy(() -> auth.register("a@b.c", "A B", "lettersonly", "en")).extracting("code").isEqualTo("WEAK_PASSWORD");
        when(users.existsByEmailIgnoreCase("a@b.c")).thenReturn(true);
        assertThatThrownBy(() -> auth.register("a@b.c", "A B", "secret123", "en")).extracting("code").isEqualTo("EMAIL_TAKEN");
    }

    @Test
    void loginIssuesVerifiableJwtAndLocksAfterRepeatedFailures() {
        User u = TestData.user(5, RoleName.MANAGER);
        u.setPasswordHash(encoder.encode("secret123"));
        when(users.findByEmailIgnoreCase("manager@test")).thenReturn(Optional.of(u));

        var token = auth.login("manager@test", "secret123");
        assertThat(jwt.parse(token.token())).hasValueSatisfying(p -> assertThat(p.userId()).isEqualTo(5));
        assertThat(token.user().role()).isEqualTo(RoleName.MANAGER);

        for (int i = 0; i < AuthService.MAX_FAILED; i++) {
            assertThatThrownBy(() -> auth.login("manager@test", "wrong-pass1")).isInstanceOf(BadCredentialsException.class);
        }
        assertThat(u.getLockedUntil()).isAfter(Instant.now());
        assertThatThrownBy(() -> auth.login("manager@test", "secret123")).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("ACCOUNT_LOCKED");
    }

    @Test
    void unknownEmailGivesSameErrorAsWrongPassword() {
        when(users.findByEmailIgnoreCase(anyString())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> auth.login("nobody@test", "secret123")).isInstanceOf(BadCredentialsException.class);
    }

    @Test
    void logoutRevokesExistingTokens() {
        User u = TestData.user(6, RoleName.STAFF);
        when(users.findById(6L)).thenReturn(Optional.of(u));
        auth.logout(6);
        assertThat(u.getTokenVersion()).isEqualTo(1);
    }

    @Test
    void passwordResetTokenIsSingleUseAndStoredHashed() {
        User u = TestData.user(7, RoleName.STAFF);
        u.setEnabled(true);
        when(users.findByEmailIgnoreCase("staff@test")).thenReturn(Optional.of(u));
        when(users.findById(7L)).thenReturn(Optional.of(u));
        String raw = auth.forgotPassword("staff@test");
        ArgumentCaptor<PasswordResetToken> t = ArgumentCaptor.forClass(PasswordResetToken.class);
        verify(tokens).save(t.capture());
        assertThat(t.getValue().getTokenHash()).isEqualTo(AuthService.sha256(raw)).isNotEqualTo(raw);

        when(tokens.findByTokenHash(AuthService.sha256(raw))).thenReturn(Optional.of(t.getValue()));
        auth.resetPassword(raw, "newpass123");
        assertThat(encoder.matches("newpass123", u.getPasswordHash())).isTrue();
        assertThat(t.getValue().getUsedAt()).isNotNull();
        assertThatThrownBy(() -> auth.resetPassword(raw, "another123")).extracting("code").isEqualTo("INVALID_RESET_TOKEN");
    }
}
