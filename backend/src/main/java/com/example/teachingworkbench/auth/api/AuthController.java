package com.example.teachingworkbench.auth.api;

import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.config.AuthenticationFilter;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseCookie;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final boolean secureCookie;
    public AuthController(AuthService auth, @Value("${app.auth.cookie-secure:false}") boolean secureCookie) {
        this.auth = auth;
        this.secureCookie = secureCookie;
    }

    @PostMapping("/register") public AuthApiModels.MeResponse register(@Valid @RequestBody AuthApiModels.Credentials body, HttpServletResponse response) {
        return complete(auth.register(body.username(), body.password()), response);
    }
    @PostMapping("/login") public AuthApiModels.MeResponse login(@Valid @RequestBody AuthApiModels.Credentials body, HttpServletResponse response) {
        return complete(auth.login(body.username(), body.password()), response);
    }
    @PostMapping("/logout") public void logout(HttpServletRequest request, HttpServletResponse response) {
        String token = cookie(request, AuthService.SESSION_COOKIE); auth.logout(token);
        response.addHeader("Set-Cookie", expiredCookie().toString()); response.setStatus(204);
    }
    @GetMapping("/me") public AuthApiModels.MeResponse me(HttpServletRequest request) {
        AppUserEntity user = (AppUserEntity) request.getAttribute(AuthenticationFilter.USER_ATTRIBUTE);
        if (user == null) throw new com.example.teachingworkbench.shared.api.ApiException(org.springframework.http.HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "请先登录");
        return view(user);
    }
    private AuthApiModels.MeResponse complete(AuthService.AuthResult result, HttpServletResponse response) {
        response.addHeader("Set-Cookie", ResponseCookie.from(AuthService.SESSION_COOKIE, result.token()).httpOnly(true).secure(secureCookie).sameSite("Lax").path("/").maxAge(Duration.ofDays(30)).build().toString());
        return view(result.user());
    }
    private AuthApiModels.MeResponse view(AppUserEntity user) { return new AuthApiModels.MeResponse(new AuthApiModels.UserView(user.getId(), user.getUsername()), auth.workspaceIds(user.getId()).stream().map(id -> new AuthApiModels.WorkspaceView(id)).toList()); }
    private String cookie(HttpServletRequest request, String name) { if (request.getCookies() == null) return null; for (Cookie c : request.getCookies()) if (name.equals(c.getName())) return c.getValue(); return null; }
    private ResponseCookie expiredCookie() { return ResponseCookie.from(AuthService.SESSION_COOKIE, "").httpOnly(true).secure(secureCookie).sameSite("Lax").path("/").maxAge(Duration.ZERO).build(); }
}
