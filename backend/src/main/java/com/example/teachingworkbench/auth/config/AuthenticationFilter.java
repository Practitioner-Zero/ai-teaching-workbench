package com.example.teachingworkbench.auth.config;

import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

@Component
public class AuthenticationFilter extends OncePerRequestFilter {
    public static final String USER_ATTRIBUTE = AuthenticationFilter.class.getName() + ".user";
    private final AuthService auth;
    private final TeacherWorkspaceRepository workspaces;
    private final boolean enabled;

    public AuthenticationFilter(AuthService auth, TeacherWorkspaceRepository workspaces,
                                @Value("${app.auth.enabled:true}") boolean enabled) {
        this.auth = auth; this.workspaces = workspaces; this.enabled = enabled;
    }

    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!enabled || !request.getRequestURI().startsWith(request.getContextPath() + "/api/")) { chain.doFilter(request, response); return; }
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.equals("/api/auth/login") || path.equals("/api/auth/register")) {
            // 登录和注册本身不依赖已有会话，也不应要求浏览器/Android WebView 注入自定义请求头。
            chain.doFilter(request, response); return;
        }
        if (path.equals("/api/auth/logout")) {
            if (unsafe(request) && !"XMLHttpRequest".equals(request.getHeader("X-Requested-With"))) { forbidden(response); return; }
            chain.doFilter(request, response); return;
        }
        String token = cookie(request, AuthService.SESSION_COOKIE);
        AppUserEntity user = token == null ? null : auth.requireByToken(token);
        if (user == null) { unauthorized(response, "请先登录"); return; }
        if (unsafe(request) && !"XMLHttpRequest".equals(request.getHeader("X-Requested-With"))) { forbidden(response); return; }
        request.setAttribute(USER_ATTRIBUTE, user);
        if (path.startsWith("/api/workspaces/") && !path.equals("/api/workspaces/bootstrap")) {
            String[] parts = path.split("/");
            if (parts.length > 3) {
                try {
                    UUID workspaceId = UUID.fromString(parts[3]);
                    var workspace = workspaces.selectById(workspaceId);
                    if (workspace == null) { chain.doFilter(request, response); return; }
                    if (!user.getId().equals(workspace.getOwnerUserId())) { forbidden(response); return; }
                } catch (IllegalArgumentException ignored) { }
            }
        }
        chain.doFilter(request, response);
    }
    private boolean unsafe(HttpServletRequest request) { return !"GET".equalsIgnoreCase(request.getMethod()) && !"HEAD".equalsIgnoreCase(request.getMethod()) && !"OPTIONS".equalsIgnoreCase(request.getMethod()); }
    private String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) return null;
        for (var c : request.getCookies()) if (name.equals(c.getName())) return c.getValue();
        return null;
    }
    private void unauthorized(HttpServletResponse response, String message) throws IOException { json(response, 401, "UNAUTHENTICATED", message); }
    private void forbidden(HttpServletResponse response) throws IOException { json(response, 403, "WORKSPACE_FORBIDDEN", "无权访问该工作区"); }
    private void json(HttpServletResponse response, int status, String code, String message) throws IOException {
        response.setStatus(status); response.setContentType(MediaType.APPLICATION_JSON_VALUE); response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"code\":\"" + code + "\",\"message\":\"" + message + "\"}");
    }
}
