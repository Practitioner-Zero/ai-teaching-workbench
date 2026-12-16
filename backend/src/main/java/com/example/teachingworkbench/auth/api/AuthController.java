package com.example.teachingworkbench.auth.api;

import com.example.teachingworkbench.auth.application.AuthRateLimitService;
import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.application.EmailDeliveryService;
import com.example.teachingworkbench.auth.application.EmailVerificationService;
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
    private final EmailVerificationService emailVerification;
    private final AuthRateLimitService rateLimits;
    private final boolean secureCookie;

    public AuthController(
            AuthService auth,
            EmailVerificationService emailVerification,
            AuthRateLimitService rateLimits,
            @Value("${app.auth.cookie-secure:false}") boolean secureCookie) {
        this.auth = auth;
        this.emailVerification = emailVerification;
        this.rateLimits = rateLimits;
        this.secureCookie = secureCookie;
    }

    @GetMapping("/config")
    public AuthApiModels.AuthConfigResponse config() {
        return new AuthApiModels.AuthConfigResponse(auth.isEmailVerificationRequired());
    }

    @PostMapping("/email/send-code")
    public AuthApiModels.SendEmailCodeResponse sendEmailCode(
            @Valid @RequestBody AuthApiModels.SendEmailCodeRequest body,
            HttpServletRequest request) {
        var result = emailVerification.sendCode(body.email(), body.purpose(), clientIp(request));
        return new AuthApiModels.SendEmailCodeResponse(
                result.maskedEmail(), result.cooldownSeconds(), result.expiresInSeconds(), result.devCode());
    }

    @PostMapping("/email/bind")
    public AuthApiModels.MeResponse bindEmail(
            @Valid @RequestBody AuthApiModels.BindEmailRequest body,
            HttpServletRequest request) {
        AppUserEntity user = (AppUserEntity) request.getAttribute(AuthenticationFilter.USER_ATTRIBUTE);
        if (user == null) throw new com.example.teachingworkbench.shared.api.ApiException(org.springframework.http.HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "请先登录");
        return view(auth.bindEmail(user.getId(), body.email(), body.code()));
    }

    @PostMapping("/register")
    public AuthApiModels.MeResponse register(
            @Valid @RequestBody AuthApiModels.RegisterRequest body,
            HttpServletRequest request,
            HttpServletResponse response) {
        rateLimits.checkRegisterIp(clientIp(request));
        return complete(auth.register(body.username(), body.password(), body.email(), body.emailCode()), response);
    }

    @PostMapping("/login")
    public AuthApiModels.MeResponse login(
            @Valid @RequestBody AuthApiModels.Credentials body,
            HttpServletRequest request,
            HttpServletResponse response) {
        rateLimits.checkLoginIp(clientIp(request));
        return complete(auth.login(body.username(), body.password()), response);
    }

    @PostMapping("/logout")
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        String token = cookie(request, AuthService.SESSION_COOKIE); auth.logout(token);
        response.addHeader("Set-Cookie", expiredCookie().toString()); response.setStatus(204);
    }

    @GetMapping("/me")
    public AuthApiModels.MeResponse me(HttpServletRequest request) {
        AppUserEntity user = (AppUserEntity) request.getAttribute(AuthenticationFilter.USER_ATTRIBUTE);
        if (user == null) throw new com.example.teachingworkbench.shared.api.ApiException(org.springframework.http.HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "请先登录");
        return view(user);
    }

    private AuthApiModels.MeResponse complete(AuthService.AuthResult result, HttpServletResponse response) {
        response.addHeader("Set-Cookie", ResponseCookie.from(AuthService.SESSION_COOKIE, result.token()).httpOnly(true).secure(secureCookie).sameSite("Lax").path("/").maxAge(Duration.ofDays(30)).build().toString());
        return view(result.user());
    }

    private AuthApiModels.MeResponse view(AppUserEntity user) {
        String masked = user.getEmail() == null ? null : EmailDeliveryService.maskEmail(user.getEmail());
        return new AuthApiModels.MeResponse(
                new AuthApiModels.UserView(user.getId(), user.getUsername(), masked, user.isEmailVerified()),
                auth.workspaceIds(user.getId()).stream().map(id -> new AuthApiModels.WorkspaceView(id)).toList());
    }

    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }

    private String cookie(HttpServletRequest request, String name) { if (request.getCookies() == null) return null; for (Cookie c : request.getCookies()) if (name.equals(c.getName())) return c.getValue(); return null; }
    private ResponseCookie expiredCookie() { return ResponseCookie.from(AuthService.SESSION_COOKIE, "").httpOnly(true).secure(secureCookie).sameSite("Lax").path("/").maxAge(Duration.ZERO).build(); }
}
