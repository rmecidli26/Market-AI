package com.marketai.auth;

import com.marketai.security.CurrentUser;
import com.marketai.user.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final UserRepository users;

    public AuthController(AuthService auth, UserRepository users) {
        this.auth = auth;
        this.users = users;
    }

    public record LoginRequest(@NotBlank @Email @Size(max = 255) String email, @NotBlank @Size(max = 128) String password) {
    }

    public record RegisterRequest(@NotBlank @Email @Size(max = 255) String email,
                                  @NotBlank @Size(min = 2, max = 150) String fullName,
                                  @NotBlank @Size(max = 128) String password,
                                  @Pattern(regexp = "en|az") String language) {
    }

    public record ForgotRequest(@NotBlank @Email String email) {
    }

    public record ResetRequest(@NotBlank @Size(max = 200) String token, @NotBlank @Size(max = 128) String newPassword) {
    }

    public record ChangeRequest(@NotBlank String currentPassword, @NotBlank @Size(max = 128) String newPassword) {
    }

    public record LanguageRequest(@Pattern(regexp = "en|az") String language) {
    }

    @PostMapping("/login")
    public AuthService.TokenResponse login(@Valid @RequestBody LoginRequest r) {
        return auth.login(r.email(), r.password());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthService.UserView register(@Valid @RequestBody RegisterRequest r) {
        return auth.register(r.email(), r.fullName(), r.password(), r.language());
    }

    @PostMapping("/logout")
    public void logout() {
        auth.logout(CurrentUser.require().id());
    }

    @PostMapping("/forgot-password")
    public Map<String, Object> forgot(@Valid @RequestBody ForgotRequest r) {
        String token = auth.forgotPassword(r.email());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("message", "If the account exists, a reset link has been sent.");
        if (token != null) out.put("demoResetToken", token); // only when EXPOSE_RESET_TOKEN=true
        return out;
    }

    @PostMapping("/reset-password")
    public Map<String, String> reset(@Valid @RequestBody ResetRequest r) {
        auth.resetPassword(r.token(), r.newPassword());
        return Map.of("message", "Password updated");
    }

    @PostMapping("/change-password")
    public void change(@Valid @RequestBody ChangeRequest r) {
        auth.changePassword(CurrentUser.require().id(), r.currentPassword(), r.newPassword());
    }

    @GetMapping("/me")
    public AuthService.UserView me() {
        return users.findById(CurrentUser.require().id()).map(AuthService.UserView::of).orElseThrow();
    }

    @PutMapping("/me/language")
    public AuthService.UserView language(@Valid @RequestBody LanguageRequest r) {
        var u = users.findById(CurrentUser.require().id()).orElseThrow();
        u.setPreferredLanguage(r.language());
        return AuthService.UserView.of(users.save(u));
    }
}
