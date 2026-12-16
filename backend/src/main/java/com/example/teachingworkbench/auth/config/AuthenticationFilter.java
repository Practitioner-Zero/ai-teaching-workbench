package com.example.teachingworkbench.auth.config;

import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.agent.application.AgentServiceIdentity;
import com.example.teachingworkbench.agent.application.AgentWorkerRequestExecutor;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import com.example.teachingworkbench.shared.api.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

import java.io.IOException;
import java.util.UUID;
import java.util.Collections;

@Component
public class AuthenticationFilter extends OncePerRequestFilter {
    public static final String USER_ATTRIBUTE = AuthenticationFilter.class.getName() + ".user";
    private final AuthService auth;
    private final TeacherWorkspaceRepository workspaces;
    private final boolean enabled;
    private final AgentServiceIdentity agentIdentity;
    private final AgentWorkerRequestExecutor workerRequests;

    public AuthenticationFilter(AuthService auth, TeacherWorkspaceRepository workspaces,
                                AgentServiceIdentity agentIdentity, AgentWorkerRequestExecutor workerRequests,
                                @Value("${app.auth.enabled:true}") boolean enabled) {
        this.auth = auth; this.workspaces = workspaces; this.agentIdentity = agentIdentity; this.workerRequests = workerRequests; this.enabled = enabled;
    }

    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!enabled || !request.getRequestURI().startsWith(request.getContextPath() + "/api/")) { chain.doFilter(request, response); return; }
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.equals("/api/auth/login") || path.equals("/api/auth/register")
                || path.equals("/api/auth/config") || path.equals("/api/auth/email/send-code")) {
            // 登录、注册、配置查询和邮箱验证码发送不依赖已有会话。
            chain.doFilter(request, response); return;
        }
        if (path.matches("/api/agent/worker-dispatches/[0-9a-fA-F-]{36}/(claim|renew|finish)")
                && ("POST".equalsIgnoreCase(request.getMethod()) || "PUT".equalsIgnoreCase(request.getMethod()))) {
            if (cookie(request, AuthService.SESSION_COOKIE) != null) { forbidden(response); return; }
            chain.doFilter(request, response); return;
        }
        String dispatchHeader = request.getHeader("X-Agent-Dispatch-Id");
        String grantHeader = request.getHeader("X-Agent-Dispatch-Grant");
        if (dispatchHeader != null || grantHeader != null) {
            if (dispatchHeader == null || grantHeader == null || cookie(request, AuthService.SESSION_COOKIE) != null
                    || Collections.list(request.getHeaders("X-Agent-Dispatch-Id")).size() != 1
                    || Collections.list(request.getHeaders("X-Agent-Dispatch-Grant")).size() != 1) { forbidden(response); return; }
            UUID dispatchId;
            UUID workspaceId;
            try {
                dispatchId = UUID.fromString(dispatchHeader);
                String[] parts = path.split("/");
                if (parts.length < 4 || !"workspaces".equals(parts[2])) { forbidden(response); return; }
                workspaceId = UUID.fromString(parts[3]);
                agentIdentity.require(request);
            } catch (IllegalArgumentException invalid) { forbidden(response); return; }
            catch (ApiException denied) { json(response, denied.status().value(), denied.code(), denied.getMessage()); return; }
            // Send the response only after the dispatch fence and business writes commit.
            var buffered = new ContentCachingResponseWrapper(response);
            try {
                workerRequests.execute(dispatchId, grantHeader, workspaceId, request.getMethod(), path, user -> {
                    request.setAttribute(USER_ATTRIBUTE, user);
                    chain.doFilter(request, buffered);
                    return buffered.getStatus();
                });
            } catch (ApiException denied) {
                buffered.resetBuffer();
                json(buffered, denied.status().value(), denied.code(), denied.getMessage());
            } catch (IOException | ServletException failure) {
                throw failure;
            } catch (Exception failure) {
                throw new ServletException("Worker request transaction failed", failure);
            }
            buffered.copyBodyToResponse();
            return;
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
