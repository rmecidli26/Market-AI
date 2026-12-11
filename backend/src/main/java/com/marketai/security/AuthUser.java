package com.marketai.security;

import com.marketai.user.RoleName;

/** Authenticated principal stored in the SecurityContext. */
public record AuthUser(Long id, String email, RoleName role) {
}
