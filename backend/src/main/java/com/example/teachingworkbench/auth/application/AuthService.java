package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.auth.persistence.AppUserRepository;
import com.example.teachingworkbench.auth.persistence.UserSessionEntity;
import com.example.teachingworkbench.auth.persistence.UserSessionRepository;
import com.example.teachingworkbench.auth.api.AuthApiModels;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

@Service
public class AuthService {
    public static final String SESSION_COOKIE = "TEACHING_SESSION";
    private final AppUserRepository users;
    private final UserSessionRepository sessions;
    private final TeacherWorkspaceRepository workspaces;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
    private final SecureRandom random = new SecureRandom();

    public AuthService(AppUserRepository users, UserSessionRepository sessions, TeacherWorkspaceRepository workspaces) {
        this.users = users; this.sessions = sessions; this.workspaces = workspaces;
    }

    @Transactional
    public AuthResult register(String username, String password) {
        String normalized = normalizeUsername(username);
        users.lockRegistration();
        if (users.findByUsername(normalized) != null) throw conflict("USERNAME_EXISTS", "用户名已存在");
        boolean firstUser = users.countUsers() == 0;
        AppUserEntity user = new AppUserEntity(UUID.randomUUID(), normalized, passwordEncoder.encode(password), "ACTIVE");
        try { users.insert(user); } catch (DuplicateKeyException ex) { throw conflict("USERNAME_EXISTS", "用户名已存在"); }
        if (firstUser) workspaces.claimAllUnowned(user.getId());
        return new AuthResult(user, issueSession(user.getId()));
    }

    @Transactional
    public AuthResult login(String username, String password) {
        AppUserEntity user = users.findByUsername(normalizeUsername(username));
        if (user == null || !passwordEncoder.matches(password, user.getPasswordHash()) || !"ACTIVE".equals(user.getStatus()))
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "用户名或密码错误");
        return new AuthResult(user, issueSession(user.getId()));
    }

    public AppUserEntity requireByToken(String token) {
        UserSessionEntity session = sessions.findActive(hash(token));
        if (session == null) return null;
        AppUserEntity user = users.selectById(session.getUserId());
        return user != null && "ACTIVE".equals(user.getStatus()) ? user : null;
    }

    public String sessionTokenHash(String token) {
        return token == null || token.isBlank() ? null : hash(token);
    }

    public void logout(String token) { if (token != null && !token.isBlank()) sessions.deleteByTokenHash(hash(token)); }

    public List<UUID> workspaceIds(UUID userId) { return workspaces.findIdsByOwnerUserId(userId); }
    public String normalizeUsername(String username) { return username == null ? "" : username.trim().toLowerCase(java.util.Locale.ROOT); }

    private String issueSession(UUID userId) {
        byte[] bytes = new byte[32]; random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sessions.insert(new UserSessionEntity(UUID.randomUUID(), userId, hash(token), OffsetDateTime.now(ZoneOffset.UTC).plusDays(30)));
        return token;
    }
    private String hash(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception ex) { throw new IllegalStateException(ex); }
    }
    private ApiException conflict(String code, String message) { return new ApiException(HttpStatus.CONFLICT, code, message); }
    public record AuthResult(AppUserEntity user, String token) {}
}
