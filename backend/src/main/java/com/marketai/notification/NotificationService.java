package com.marketai.notification;

import com.marketai.user.RoleName;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

@Service
public class NotificationService {
    private final NotificationRepository repo;
    private final JdbcTemplate jdbc;

    public NotificationService(NotificationRepository repo, JdbcTemplate jdbc) {
        this.repo = repo;
        this.jdbc = jdbc;
    }

    public record Message(String titleEn, String titleAz, String messageEn, String messageAz) {
    }

    /**
     * Creates a notification visible to the given role (null = everyone). A non-null dedupeKey
     * guarantees the same alert is only raised once (e.g. per product per day).
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void notify(Notification.Type type, Notification.Severity severity, RoleName role, Long productId,
                       Message m, String dedupeKey) {
        if (dedupeKey != null && repo.existsByDedupeKey(dedupeKey)) return;
        Notification n = new Notification();
        n.setType(type);
        n.setSeverity(severity);
        n.setTargetRole(role == null ? null : role.name());
        n.setProductId(productId);
        n.setTitleEn(trim(m.titleEn(), 200));
        n.setTitleAz(trim(m.titleAz(), 200));
        n.setMessageEn(trim(m.messageEn(), 1000));
        n.setMessageAz(trim(m.messageAz(), 1000));
        n.setDedupeKey(dedupeKey);
        try {
            repo.save(n);
        } catch (DataIntegrityViolationException ignored) {
            // concurrent duplicate - fine
        }
    }

    /** Admins see everything; managers see MANAGER + STAFF + global; staff see STAFF + global. */
    static List<String> visibleRoles(RoleName role) {
        return switch (role) {
            case ADMIN -> List.of("ADMIN", "MANAGER", "STAFF");
            case MANAGER -> List.of("MANAGER", "STAFF");
            case STAFF -> List.of("STAFF");
        };
    }

    public List<Map<String, Object>> list(long userId, RoleName role, boolean unreadOnly, int limit) {
        String roles = String.join(",", visibleRoles(role).stream().map(r -> "'" + r + "'").toList());
        String sql = "SELECT n.id, n.type, n.severity, n.product_id AS \"productId\", n.title_en AS \"titleEn\", "
                + "n.title_az AS \"titleAz\", n.message_en AS \"messageEn\", n.message_az AS \"messageAz\", "
                + "n.created_at AS \"createdAt\", (r.notification_id IS NOT NULL) AS read "
                + "FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ? "
                + "WHERE (n.user_id = ? OR (n.user_id IS NULL AND (n.target_role IS NULL OR n.target_role IN (" + roles + ")))) "
                + (unreadOnly ? "AND r.notification_id IS NULL " : "")
                + "ORDER BY n.created_at DESC LIMIT ?";
        return jdbc.queryForList(sql, userId, userId, Math.min(Math.max(limit, 1), 200));
    }

    public long unreadCount(long userId, RoleName role) {
        String roles = String.join(",", visibleRoles(role).stream().map(r -> "'" + r + "'").toList());
        Long c = jdbc.queryForObject("SELECT count(*) FROM notifications n LEFT JOIN notification_reads r "
                + "ON r.notification_id = n.id AND r.user_id = ? WHERE r.notification_id IS NULL AND "
                + "(n.user_id = ? OR (n.user_id IS NULL AND (n.target_role IS NULL OR n.target_role IN (" + roles + "))))",
                Long.class, userId, userId);
        return c == null ? 0 : c;
    }

    @Transactional
    public void markRead(long userId, long notificationId) {
        jdbc.update("INSERT INTO notification_reads (notification_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                notificationId, userId);
    }

    @Transactional
    public void markAllRead(long userId, RoleName role) {
        list(userId, role, true, 200).forEach(n -> markRead(userId, ((Number) n.get("id")).longValue()));
    }

    private static String trim(String s, int max) {
        return s == null ? "" : s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }

}
