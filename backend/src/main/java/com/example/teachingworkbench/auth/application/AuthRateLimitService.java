package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.shared.api.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-process sliding-window IP rate limiter for sensitive auth endpoints (register / login).
 */
@Service
public class AuthRateLimitService {
    private final int registerPerHour;
    private final int loginPer15Min;
    private final ConcurrentHashMap<String, Deque<Long>> buckets = new ConcurrentHashMap<>();

    public AuthRateLimitService(
            @Value("${app.auth.register-ip-limit-per-hour:10}") int registerPerHour,
            @Value("${app.auth.login-ip-limit-per-15min:30}") int loginPer15Min) {
        this.registerPerHour = registerPerHour;
        this.loginPer15Min = loginPer15Min;
    }

    public void checkRegisterIp(String clientIp) {
        if (registerPerHour <= 0 || clientIp == null || clientIp.isBlank()) return;
        enforce("register:" + clientIp, registerPerHour, 3600_000L, "注册操作过于频繁，请稍后再试");
    }

    public void checkLoginIp(String clientIp) {
        if (loginPer15Min <= 0 || clientIp == null || clientIp.isBlank()) return;
        enforce("login:" + clientIp, loginPer15Min, 900_000L, "登录尝试过于频繁，请 15 分钟后再试");
    }

    private void enforce(String key, int limit, long windowMs, String message) {
        long now = Instant.now().toEpochMilli();
        Deque<Long> timestamps = buckets.computeIfAbsent(key, ignored -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && now - timestamps.peekFirst() >= windowMs) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= limit) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "AUTH_RATE_LIMITED", message, Map.of());
            }
            timestamps.addLast(now);
        }
    }
}
