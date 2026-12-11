package com.marketai.notification;

import com.marketai.security.AuthUser;
import com.marketai.security.CurrentUser;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    private final NotificationService service;

    public NotificationController(NotificationService service) {
        this.service = service;
    }

    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(defaultValue = "false") boolean unreadOnly,
                                          @RequestParam(defaultValue = "50") int limit) {
        AuthUser u = CurrentUser.require();
        return service.list(u.id(), u.role(), unreadOnly, limit);
    }

    @GetMapping("/unread-count")
    public Map<String, Long> unread() {
        AuthUser u = CurrentUser.require();
        return Map.of("count", service.unreadCount(u.id(), u.role()));
    }

    @PostMapping("/{id}/read")
    public void read(@PathVariable long id) {
        service.markRead(CurrentUser.require().id(), id);
    }

    @PostMapping("/read-all")
    public void readAll() {
        AuthUser u = CurrentUser.require();
        service.markAllRead(u.id(), u.role());
    }
}
