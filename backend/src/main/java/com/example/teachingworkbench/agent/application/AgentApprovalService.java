package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.persistence.AgentApprovalMapper;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper.CandidateRow;
import com.example.teachingworkbench.auth.config.AuthenticationFilter;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.HexFormat;

@Service
public class AgentApprovalService {
    private final AgentApprovalMapper mapper;
    private final TeacherWorkspaceRepository workspaces;
    public AgentApprovalService(AgentApprovalMapper mapper, TeacherWorkspaceRepository workspaces) {
        this.mapper = mapper; this.workspaces = workspaces;
    }

    // Approval and the business write must share the candidate execution transaction.
    @Transactional(propagation = Propagation.MANDATORY)
    public void require(CandidateRow candidate) {
        var attributes = RequestContextHolder.getRequestAttributes();
        var principal = attributes instanceof ServletRequestAttributes servlet
                ? servlet.getRequest().getAttribute(AuthenticationFilter.USER_ATTRIBUTE) : null;
        if (!(principal instanceof AppUserEntity user))
            throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "请先登录再确认操作。");
        var workspace = workspaces.selectById(candidate.workspaceId());
        if (workspace == null || !user.getId().equals(workspace.getOwnerUserId()))
            throw new ApiException(HttpStatus.FORBIDDEN, "WORKSPACE_FORBIDDEN", "你暂时无法确认这项操作。");
        var locked = mapper.lock(candidate.workspaceId(), candidate.id());
        if (locked == null || !digest(locked).equals(digest(candidate))
                || !locked.status().equals(candidate.status())
                || !locked.expiresAt().toInstant().equals(candidate.expiresAt().toInstant())) changed();
        String digest = digest(candidate);
        var approval = mapper.find(candidate.workspaceId(), candidate.id());
        if (approval != null) {
            if (!approval.approvedBy().equals(user.getId()) || !approval.commandDigest().equals(digest)
                    || !approval.expiresAt().toInstant().equals(candidate.expiresAt().toInstant())) changed();
            // A completed operation may be replayed after expiry, but never performed again.
            if (!"EXECUTED".equals(candidate.status()) && !approval.expiresAt().isAfter(OffsetDateTime.now())) changed();
            return;
        }
        if (!"READY_FOR_CONFIRMATION".equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) changed();
        mapper.insert(new AgentApprovalMapper.Approval(candidate.workspaceId(), candidate.id(), user.getId(), digest, candidate.expiresAt()));
    }

    static String digest(CandidateRow candidate) {
        try {
            var hash = MessageDigest.getInstance("SHA-256");
            for (String part : new String[]{"v1", candidate.workspaceId().toString(), candidate.id().toString(),
                    candidate.commandType(), candidate.idempotencyKey(), candidate.commandPayload(), candidate.previewPayload()}) {
                byte[] bytes = part.getBytes(StandardCharsets.UTF_8);
                hash.update(ByteBuffer.allocate(4).putInt(bytes.length).array());
                hash.update(bytes);
            }
            return HexFormat.of().formatHex(hash.digest());
        } catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }
    private static void changed() {
        throw new ApiException(HttpStatus.CONFLICT, "AGENT_APPROVAL_CHANGED", "这项操作已变化或过期，请重新查看后确认。");
    }
}
