package com.marketai.user;

import com.marketai.audit.AuditService;
import com.marketai.auth.AuthService;
import com.marketai.common.ApiException;
import com.marketai.security.CurrentUser;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

@Service
public class UserService {
    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    public UserService(UserRepository users, RoleRepository roles, PasswordEncoder encoder, AuditService audit) {
        this.users = users;
        this.roles = roles;
        this.encoder = encoder;
        this.audit = audit;
    }

    public List<AuthService.UserView> list() {
        return users.findAllByOrderByCreatedAtDesc().stream().map(AuthService.UserView::of).toList();
    }

    @Transactional
    public AuthService.UserView create(String email, String fullName, String password, RoleName role) {
        AuthService.validatePassword(password);
        if (users.existsByEmailIgnoreCase(email)) throw ApiException.conflict("EMAIL_TAKEN", "E-mail already in use");
        User u = new User();
        u.setEmail(email.strip().toLowerCase());
        u.setFullName(fullName.strip());
        u.setPasswordHash(encoder.encode(password));
        u.setRole(roles.findByName(role).orElseThrow());
        users.save(u);
        audit.log("USER_CREATED", "USER", u.getId(), Map.of("email", u.getEmail(), "role", role.name()));
        return AuthService.UserView.of(u);
    }

    @Transactional
    public AuthService.UserView update(long id, String fullName, RoleName role, Boolean enabled) {
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("User"));
        boolean self = id == CurrentUser.require().id();
        boolean demotingAdmin = u.roleName() == RoleName.ADMIN && ((role != null && role != RoleName.ADMIN)
                || Boolean.FALSE.equals(enabled));
        if (demotingAdmin && users.countByRole_Name(RoleName.ADMIN) <= 1) {
            throw ApiException.conflict("LAST_ADMIN", "At least one active administrator is required");
        }
        if (self && Boolean.FALSE.equals(enabled)) {
            throw ApiException.conflict("CANNOT_DISABLE_SELF", "You cannot disable your own account");
        }
        if (fullName != null && !fullName.isBlank()) u.setFullName(fullName.strip());
        if (role != null && role != u.roleName()) {
            u.setRole(roles.findByName(role).orElseThrow());
            u.setTokenVersion(u.getTokenVersion() + 1);
        }
        if (enabled != null && enabled != u.isEnabled()) {
            u.setEnabled(enabled);
            u.setTokenVersion(u.getTokenVersion() + 1);
        }
        users.save(u);
        audit.log("USER_UPDATED", "USER", id, Map.of("role", u.roleName().name(), "enabled", u.isEnabled()));
        return AuthService.UserView.of(u);
    }

    @Transactional
    public void delete(long id) {
        if (id == CurrentUser.require().id()) throw ApiException.conflict("CANNOT_DELETE_SELF", "You cannot delete yourself");
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("User"));
        if (u.roleName() == RoleName.ADMIN && users.countByRole_Name(RoleName.ADMIN) <= 1) {
            throw ApiException.conflict("LAST_ADMIN", "At least one administrator is required");
        }
        users.delete(u);
        audit.log("USER_DELETED", "USER", id, Map.of("email", u.getEmail()));
    }
}
