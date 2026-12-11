package com.marketai.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.security.CurrentUser;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Map;

@Service
public class AuditService {
    private final AuditLogRepository repo;
    private final ObjectMapper mapper;

    public AuditService(AuditLogRepository repo, ObjectMapper mapper) {
        this.repo = repo;
        this.mapper = mapper;
    }

    @Transactional
    public void log(String action, String entityType, Object entityId, Map<String, ?> details) {
        var user = CurrentUser.get();
        write(user.map(u -> u.id()).orElse(null), user.map(u -> u.email()).orElse(null),
                action, entityType, entityId, details);
    }

    /** For actions performed before the user is authenticated (login, registration, password reset). */
    @Transactional
    public void logAs(Long userId, String email, String action, Map<String, ?> details) {
        write(userId, email, action, "USER", userId, details);
    }

    private void write(Long userId, String email, String action, String entityType, Object entityId,
                       Map<String, ?> details) {
        AuditLog a = new AuditLog();
        a.setUserId(userId);
        a.setUserEmail(email);
        a.setAction(action);
        a.setEntityType(entityType);
        a.setEntityId(entityId == null ? null : String.valueOf(entityId));
        try {
            a.setDetails(details == null ? null : mapper.writeValueAsString(details));
        } catch (JsonProcessingException e) {
            a.setDetails(String.valueOf(details));
        }
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            HttpServletRequest req = attrs.getRequest();
            a.setIpAddress(req.getRemoteAddr());
        }
        repo.save(a);
    }
}
