package com.marketai.settings;

import com.marketai.security.CurrentUser;
import com.marketai.user.RoleName;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/settings")
public class SettingsController {
    private final SettingsService settings;

    public SettingsController(SettingsService settings) {
        this.settings = settings;
    }

    public record UpdateRequest(@NotNull String value) {
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public List<AppSetting> list() {
        return settings.all();
    }

    @PutMapping("/{key}")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public AppSetting update(@PathVariable String key, @RequestBody @jakarta.validation.Valid UpdateRequest req) {
        return settings.update(key, req.value(), CurrentUser.require().role() == RoleName.ADMIN);
    }
}
