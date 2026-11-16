package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentRunModels.*;
import com.example.teachingworkbench.agent.persistence.AgentRunMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.time.OffsetDateTime;
import java.util.UUID;

@Service
public class AgentRunService {
    private final AgentRunMapper mapper;
    private final WorkbenchService workbench;
    private final ObjectMapper json;

    public AgentRunService(AgentRunMapper mapper, WorkbenchService workbench, ObjectMapper json) {
        this.mapper = mapper; this.workbench = workbench; this.json = json;
    }

    @Transactional
    public RunView claim(UUID workspaceId, UUID requestId, ClaimRequest request) {
        workbench.getBootstrap(workspaceId);
        validateJson(request.inputJson());
        mapper.lockWorkspace(workspaceId);
        var existing = mapper.find(workspaceId, requestId);
        if (existing != null) {
            if (!existing.conversationId().equals(request.conversationId()) || !existing.fingerprint().equals(request.fingerprint()))
                throw conflict("AGENT_REQUEST_CONFLICT", "这次提问已发生变化，请重新发送。");
            return view(existing, false);
        }
        if (mapper.active(workspaceId, request.conversationId()) > 0)
            throw conflict("AGENT_CONVERSATION_BUSY", "上一条请求仍在处理，请稍后再试。");
        var row = new AgentRunMapper.Row(workspaceId, requestId, request.conversationId(), request.fingerprint(),
                request.inputJson(), UUID.randomUUID(), "RUNNING", null, OffsetDateTime.now().plusSeconds(120), null, null, null, 0);
        mapper.insert(row);
        return view(row, true);
    }

    @Transactional
    public RunView finish(UUID workspaceId, UUID requestId, FinishRequest request) {
        workbench.getBootstrap(workspaceId);
        validateJson(request.resultJson());
        mapper.lockWorkspace(workspaceId);
        var existing = mapper.find(workspaceId, requestId);
        if (existing == null || !existing.ownerToken().equals(request.ownerToken()))
            throw conflict("AGENT_RUN_CHANGED", "这次处理的状态已变化，请刷新后查看。");
        if (!"RUNNING".equals(existing.state())) {
            if (existing.state().equals(request.state()) && request.resultJson().equals(existing.resultJson())) return view(existing, false);
            throw conflict("AGENT_RUN_CHANGED", "这次处理的状态已变化，请刷新后查看。");
        }
        if (mapper.finish(workspaceId, requestId, request.ownerToken(), request.state(), request.resultJson()) != 1)
            throw conflict("AGENT_RUN_CHANGED", "这次处理的状态已变化，请刷新后查看。");
        return view(mapper.find(workspaceId, requestId), false);
    }

    @Transactional
    public RunView checkpoint(UUID workspaceId, UUID requestId, CheckpointRequest request) {
        workbench.getBootstrap(workspaceId);
        validateJson(request.checkpointJson());
        mapper.lockWorkspace(workspaceId);
        if (mapper.checkpoint(workspaceId, requestId, request.ownerToken(), request.expectedVersion(),
                request.checkpointJson(), OffsetDateTime.now().plusSeconds(120)) != 1)
            throw conflict("AGENT_RUN_CHANGED", "处理进度已变化，请先找回最新结果。");
        return view(mapper.find(workspaceId, requestId), true);
    }

    @Transactional
    public RunView resume(UUID workspaceId, UUID requestId, ResumeRequest request) {
        workbench.getBootstrap(workspaceId);
        mapper.lockWorkspace(workspaceId);
        var row = mapper.find(workspaceId, requestId);
        if (row == null || !row.conversationId().equals(request.conversationId()) || row.checkpointJson() == null
                || mapper.active(workspaceId, request.conversationId()) > 0
                || mapper.reclaim(workspaceId, requestId, UUID.randomUUID(), OffsetDateTime.now().plusSeconds(120)) != 1)
            throw conflict("AGENT_RUN_NOT_RESUMABLE", "暂时不能继续这次处理，请先核对处理结果。");
        return view(mapper.find(workspaceId, requestId), true);
    }

    @Transactional(readOnly = true)
    public RunView find(UUID workspaceId, UUID conversationId, UUID requestId) {
        workbench.getBootstrap(workspaceId);
        var row = mapper.find(workspaceId, requestId);
        return row == null || !row.conversationId().equals(conversationId) ? null : view(row, false);
    }

    @Transactional(readOnly = true)
    public RunView latest(UUID workspaceId, UUID conversationId) {
        workbench.getBootstrap(workspaceId);
        var row = mapper.latest(workspaceId, conversationId);
        return row == null ? null : view(row, false);
    }

    private RunView view(AgentRunMapper.Row row, boolean claimed) {
        return new RunView(row.requestId(), row.conversationId(), row.ownerToken(), row.state(), row.inputJson(), row.resultJson(), row.leaseUntil(), claimed, row.checkpointJson(), row.checkpointVersion());
    }
    private void validateJson(String value) {
        try { if (!json.readTree(value).isObject()) throw new IllegalArgumentException(); }
        catch (Exception error) { throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_AGENT_RUN", "这次处理的信息不完整，请重新发送。"); }
    }
    private ApiException conflict(String code, String message) { return new ApiException(HttpStatus.CONFLICT, code, message); }
}
