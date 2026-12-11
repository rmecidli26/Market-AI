package com.marketai.user;

import com.marketai.auth.AuthService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/users")
@PreAuthorize("hasRole('ADMIN')")
public class UserController {
    private final UserService service;

    public UserController(UserService service) {
        this.service = service;
    }

    public record CreateRequest(@NotBlank @Email String email, @NotBlank @Size(min = 2, max = 150) String fullName,
                                @NotBlank @Size(max = 128) String password, @NotNull RoleName role) {
    }

    public record UpdateRequest(@Size(max = 150) String fullName, RoleName role, Boolean enabled) {
    }

    @GetMapping
    public List<AuthService.UserView> list() {
        return service.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AuthService.UserView create(@Valid @RequestBody CreateRequest r) {
        return service.create(r.email(), r.fullName(), r.password(), r.role());
    }

    @PutMapping("/{id}")
    public AuthService.UserView update(@PathVariable long id, @Valid @RequestBody UpdateRequest r) {
        return service.update(id, r.fullName(), r.role(), r.enabled());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id) {
        service.delete(id);
    }
}
