package com.marketai.security;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;

public final class CurrentUser {
    private CurrentUser() {
    }

    public static Optional<AuthUser> get() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a != null && a.getPrincipal() instanceof AuthUser u ? Optional.of(u) : Optional.empty();
    }

    public static Long idOrNull() {
        return get().map(AuthUser::id).orElse(null);
    }

    public static AuthUser require() {
        return get().orElseThrow(() -> new org.springframework.security.access.AccessDeniedException("not authenticated"));
    }
}
