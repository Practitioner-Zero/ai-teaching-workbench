package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentWorkerDispatchModels.*;
import com.example.teachingworkbench.agent.persistence.AgentRunMapper;
import com.example.teachingworkbench.agent.persistence.AgentWorkerDispatchMapper;
import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.auth.persistence.AppUserRepository;
import com.example.teachingworkbench.auth.persistence.UserSessionRepository;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Service
public class AgentWorkerDispatchService {
    private static final int LEASE_SECONDS = 90;
    private static final int GRANT_SECONDS = 30;
    private static final int TASK_SECONDS = 900;
    private final AgentWorkerDispatchMapper mapper;
    private final AgentRunMapper runs;
    private final UserSessionRepository sessions;
    private final AuthService auth;
    private final WorkbenchService workbench;
    private final ObjectMapper json;
    private final TeacherWorkspaceRepository workspaces;
    private final AppUserRepository users;
    private final SecureRandom random = new SecureRandom();

    public AgentWorkerDispatchService(AgentWorkerDispatchMapper mapper, AgentRunMapper runs, UserSessionRepository sessions,
                                      AuthService auth, WorkbenchService workbench, ObjectMapper json,
                                      TeacherWorkspaceRepository workspaces, AppUserRepository users) {
        this.mapper = mapper; this.runs = runs; this.sessions = sessions; this.auth = auth; this.workbench = workbench;
        this.json = json; this.workspaces = workspaces; this.users = users;
    }

    @Transactional
    public DispatchView create(CreateRequest request, AppUserEntity user, String sessionCookie) {
        requireActiveUser(user);
        var session = sessions.findActive(auth.sessionTokenHash(sessionCookie));
        if (session == null || !session.getUserId().equals(user.getId())) throw unauthenticated();
        var workspace = workspaces.selectById(request.workspaceId());
        if (workspace == null || !user.getId().equals(workspace.getOwnerUserId())) throw forbidden();
        workbench.getBootstrap(request.workspaceId());
        runs.lockWorkspace(request.workspaceId());
        validateInput(request.inputJson(), request.workspaceId(), request.requestId(), request.conversationId());
        var existing = mapper.findByWorkspaceRequest(request.workspaceId(), request.requestId());
        if (existing != null) {
            if (!existing.userId().equals(user.getId()) || !existing.conversationId().equals(request.conversationId())
                    || !existing.inputJson().equals(request.inputJson())) throw conflict();
            return view(existing);
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        UUID id = UUID.randomUUID();
        var row = new AgentWorkerDispatchMapper.DispatchRow(id, request.workspaceId(), request.requestId(),
                request.conversationId(), user.getId(), session.getId(), auth.sessionTokenHash(sessionCookie),
                request.inputJson(), "QUEUED", null, null, null, null, now.plusSeconds(TASK_SECONDS), now, now);
        mapper.insert(row);
        return view(row);
    }

    @Transactional
    public DispatchView lookup(UUID workspaceId, UUID requestId, UUID conversationId, AppUserEntity user, boolean cancel) {
        requireActiveUser(user);
        var found = mapper.findByWorkspaceRequest(workspaceId, requestId);
        if (found == null) return null;
        var row = mapper.lock(found.dispatchId());
        if (!row.userId().equals(user.getId()) || !row.conversationId().equals(conversationId)) throw forbidden();
        requireSession(row);
        if (cancel && "QUEUED".equals(row.status())) {
            if (mapper.cancelQueued(row.dispatchId()) != 1) throw conflict();
            row = mapper.lock(row.dispatchId());
        }
        return view(row);
    }

    @Transactional
    public ClaimView claim(UUID dispatchId) {
        var row = mapper.lock(dispatchId);
        if (row != null && !("QUEUED".equals(row.status()) || "RUNNING".equals(row.status())))
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_DISPATCH_TERMINAL", "这项任务已经结束，请查看处理结果。");
        if (row != null && !row.expiresAt().isAfter(OffsetDateTime.now(ZoneOffset.UTC)))
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_DISPATCH_EXPIRED", "这项任务已超时，请重新发送。");
        if (row == null || !("QUEUED".equals(row.status()) || ("RUNNING".equals(row.status()) && row.leaseUntil() != null && !row.leaseUntil().isAfter(OffsetDateTime.now(ZoneOffset.UTC)))) || !row.expiresAt().isAfter(OffsetDateTime.now(ZoneOffset.UTC)))
            throw unavailable();
        var session = mapper.sessionAuthorization(row.workspaceId(), row.userId(), row.sessionId(), row.sessionTokenHash());
        if (session == null || !"ACTIVE".equals(session.userStatus()) || !row.userId().equals(session.ownerUserId()))
            throw unauthenticated();
        UUID lease = UUID.randomUUID();
        String grant = randomToken();
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        OffsetDateTime leaseUntil = now.plusSeconds(LEASE_SECONDS);
        OffsetDateTime grantUntil = now.plusSeconds(GRANT_SECONDS);
        int changed = "QUEUED".equals(row.status()) ? mapper.claim(dispatchId, lease, leaseUntil, hash(grant), grantUntil)
                : mapper.reclaim(dispatchId, lease, leaseUntil, hash(grant), grantUntil);
        if (changed != 1) throw unavailable();
        return new ClaimView(view(new AgentWorkerDispatchMapper.DispatchRow(row.dispatchId(), row.workspaceId(), row.requestId(),
                row.conversationId(), row.userId(), row.sessionId(), row.sessionTokenHash(), row.inputJson(), "RUNNING",
                lease, leaseUntil, hash(grant), grantUntil, row.expiresAt(), row.createdAt(), now)), row.inputJson(), lease, grant, leaseUntil, grantUntil);
    }

    @Transactional
    public ClaimView renew(UUID dispatchId, UUID leaseToken) {
        var row = mapper.lock(dispatchId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (row == null || !"RUNNING".equals(row.status()) || !leaseToken.equals(row.leaseToken())
                || row.leaseUntil() == null || !row.leaseUntil().isAfter(now) || !row.expiresAt().isAfter(now)) throw unavailable();
        requireSession(row);
        UUID nextLease = UUID.randomUUID();
        String grant = randomToken();
        OffsetDateTime leaseUntil = now.plusSeconds(LEASE_SECONDS);
        OffsetDateTime grantUntil = now.plusSeconds(GRANT_SECONDS);
        if (mapper.renew(dispatchId, leaseToken, nextLease, leaseUntil, hash(grant), grantUntil) != 1) throw unavailable();
        var renewed = new AgentWorkerDispatchMapper.DispatchRow(row.dispatchId(), row.workspaceId(), row.requestId(),
                row.conversationId(), row.userId(), row.sessionId(), row.sessionTokenHash(), row.inputJson(), "RUNNING",
                nextLease, leaseUntil, hash(grant), grantUntil, row.expiresAt(), row.createdAt(), now);
        return new ClaimView(view(renewed), row.inputJson(), nextLease, grant, leaseUntil, grantUntil);
    }

    @Transactional
    public void finish(UUID dispatchId, UUID leaseToken, String status) {
        if (!("COMPLETED".equals(status) || "FAILED".equals(status) || "CANCELLED".equals(status)))
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AGENT_DISPATCH_STATUS", "任务状态无效，请刷新后重试。");
        var row = mapper.lock(dispatchId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (row == null || !"RUNNING".equals(row.status()) || !leaseToken.equals(row.leaseToken())
                || row.leaseUntil() == null || !row.leaseUntil().isAfter(now) || !row.expiresAt().isAfter(now)) throw unavailable();
        requireSession(row);
        var run = runs.find(row.workspaceId(), row.requestId());
        if (run == null || !row.conversationId().equals(run.conversationId()) || !matchesRunOutcome(status, run.state(), run.resultJson()))
            throw conflict();
        if (mapper.finish(dispatchId, leaseToken, status) != 1) throw unavailable();
    }

    private boolean matchesRunOutcome(String dispatchStatus, String runState, String resultJson) {
        if (resultJson == null) return false;
        if ("COMPLETED".equals(dispatchStatus)) return "COMPLETED".equals(runState);
        if (!"FAILED".equals(runState)) return false;
        try {
            var marker = json.readTree(resultJson).path("termination").asText();
            return "FAILED".equals(dispatchStatus) ? "FAILED".equals(marker)
                    : "CANCELLED".equals(dispatchStatus) && "CANCELLED".equals(marker);
        } catch (Exception ignored) {
            return false;
        }
    }

    // Admission failures have no execution record. Keep that distinction explicit.
    @Transactional
    public void reject(UUID dispatchId, UUID leaseToken) {
        var row = mapper.lock(dispatchId);
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        if (row == null || !"RUNNING".equals(row.status()) || !leaseToken.equals(row.leaseToken())
                || row.leaseUntil() == null || !row.leaseUntil().isAfter(now) || !row.expiresAt().isAfter(now)) throw unavailable();
        requireSession(row);
        if (runs.find(row.workspaceId(), row.requestId()) != null) throw conflict();
        if (mapper.finish(dispatchId, leaseToken, "FAILED") != 1) throw unavailable();
    }

    @Transactional
    public AppUserEntity authorize(UUID dispatchId, String grantToken, UUID workspaceId, String method, String path) {
        var row = mapper.lock(dispatchId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (row == null || !"RUNNING".equals(row.status()) || !workspaceId.equals(row.workspaceId())
                || !row.expiresAt().isAfter(now)
                || row.leaseUntil() == null || !row.leaseUntil().isAfter(now)
                || row.grantExpiresAt() == null || !row.grantExpiresAt().isAfter(now)
                || grantToken == null || row.grantHash() == null
                || !MessageDigest.isEqual(row.grantHash().getBytes(StandardCharsets.US_ASCII), hash(grantToken).getBytes(StandardCharsets.US_ASCII)))
            throw forbidden();
        requireSession(row);
        if (!allowed(method, path, row)) throw forbidden();
        var user = users.selectById(row.userId());
        if (user == null || !"ACTIVE".equals(user.getStatus())) throw unauthenticated();
        return user;
    }

    private boolean allowed(String method, String path, AgentWorkerDispatchMapper.DispatchRow row) {
        var run = java.util.regex.Pattern.compile("/api/workspaces/([0-9a-fA-F-]{36})/agent/runs/([0-9a-fA-F-]{36})/(claim|checkpoint|resume|result)").matcher(path);
        if (run.matches()) return row.workspaceId().toString().equalsIgnoreCase(run.group(1))
                && row.requestId().toString().equalsIgnoreCase(run.group(2))
                && (("POST".equals(method) && ("claim".equals(run.group(3)) || "resume".equals(run.group(3))))
                || ("PUT".equals(method) && ("checkpoint".equals(run.group(3)) || "result".equals(run.group(3)))));
        var conversation = java.util.regex.Pattern.compile("/api/workspaces/([0-9a-fA-F-]{36})/agent/runs/conversations/([0-9a-fA-F-]{36})/(latest|([0-9a-fA-F-]{36}))").matcher(path);
        if (conversation.matches()) return "GET".equals(method)
                && row.workspaceId().toString().equalsIgnoreCase(conversation.group(1))
                && row.conversationId().toString().equalsIgnoreCase(conversation.group(2))
                && ("latest".equals(conversation.group(3)) || row.requestId().toString().equalsIgnoreCase(conversation.group(4)));
        var memory = java.util.regex.Pattern.compile("/api/workspaces/([0-9a-fA-F-]{36})/agent/memory/conversations/([0-9a-fA-F-]{36})").matcher(path);
        if (memory.matches()) return row.workspaceId().toString().equalsIgnoreCase(memory.group(1))
                && row.conversationId().toString().equalsIgnoreCase(memory.group(2))
                && ("GET".equals(method) || "PUT".equals(method));
        if ("GET".equals(method)) {
            return path.matches("/api/workspaces/[0-9a-fA-F-]{36}/(bootstrap|compensation-rules|lesson-groups|lessons|dashboard)")
                    || path.matches("/api/workspaces/[0-9a-fA-F-]{36}/salary-months/[0-9]{4}-[0-9]{2}")
                    || path.matches("/api/workspaces/[0-9a-fA-F-]{36}/agent/(knowledge-rules|candidates/[0-9a-fA-F-]{36}/status)");
        }
        if (("PUT".equals(method) || "DELETE".equals(method))
                && path.matches("/api/workspaces/[0-9a-fA-F-]{36}/agent/memory/preferences/response-style")) return true;
        return "POST".equals(method) && (path.matches("/api/workspaces/[0-9a-fA-F-]{36}/agent/(lesson-candidates|lesson-mutation-candidates|recurring-schedule-candidates|catalog-mutation-candidates|knowledge-rule-candidates)")
                || path.matches("/api/workspaces/[0-9a-fA-F-]{36}/agent/lesson-confirmation-candidates/[0-9a-fA-F-]{36}"));
    }

    private void validateInput(String value, UUID workspace, UUID request, UUID conversation) {
        try {
            var node = json.readTree(value);
            if (!node.isObject() || !workspace.toString().equals(node.path("workspaceId").asText())
                    || !request.toString().equals(node.path("requestId").asText())
                    || !conversation.toString().equals(node.path("conversationId").asText())
                    || !node.path("message").isTextual() || node.path("message").asText().isBlank()) throw new IllegalArgumentException();
        } catch (Exception ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AGENT_DISPATCH", "这次助手请求信息不完整，请重新发送。");
        }
    }

    private void requireSession(AgentWorkerDispatchMapper.DispatchRow row) {
        var session = mapper.sessionAuthorization(row.workspaceId(), row.userId(), row.sessionId(), row.sessionTokenHash());
        if (session == null || !"ACTIVE".equals(session.userStatus()) || !row.userId().equals(session.ownerUserId())) throw unauthenticated();
    }
    private DispatchView view(AgentWorkerDispatchMapper.DispatchRow row) {
        return new DispatchView(row.dispatchId(), row.workspaceId(), row.requestId(), row.conversationId(), row.status(), row.expiresAt());
    }
    private void requireActiveUser(AppUserEntity user) { if (user == null || !"ACTIVE".equals(user.getStatus())) throw unauthenticated(); }
    private ApiException unauthenticated() { return new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "登录状态已失效，请重新登录后重试。"); }
    private ApiException forbidden() { return new ApiException(HttpStatus.FORBIDDEN, "AGENT_DISPATCH_FORBIDDEN", "无法确认此任务的授权范围。"); }
    private ApiException unavailable() { return new ApiException(HttpStatus.CONFLICT, "AGENT_DISPATCH_UNAVAILABLE", "这项后台任务已失效或正在处理中，请刷新状态。"); }
    private ApiException conflict() { return new ApiException(HttpStatus.CONFLICT, "AGENT_DISPATCH_CONFLICT", "这次助手请求已变化，请重新发送。"); }
    private String randomToken() { byte[] bytes = new byte[32]; random.nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private String hash(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception ex) { throw new IllegalStateException(ex); }
    }
}
