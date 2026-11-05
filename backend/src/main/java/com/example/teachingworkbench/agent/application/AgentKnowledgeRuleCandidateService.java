package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CreateKnowledgeRuleCandidateRequest;
import com.example.teachingworkbench.agent.api.AgentApiModels.KnowledgeRuleCandidateCommand;
import com.example.teachingworkbench.agent.api.AgentApiModels.KnowledgeRuleCandidateView;
import com.example.teachingworkbench.agent.api.AgentApiModels.KnowledgeRuleView;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentKnowledgeRuleCandidateService {
    private static final String COMMAND_TYPE = "KNOWLEDGE_RULE_CREATE";
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final AgentKnowledgeRuleService knowledgeRuleService;

    public AgentKnowledgeRuleCandidateService(AgentCandidateMapper mapper, AgentKnowledgeRuleService knowledgeRuleService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.knowledgeRuleService = knowledgeRuleService;
    }

    @Transactional
    public KnowledgeRuleCandidateView create(UUID workspaceId, CreateKnowledgeRuleCandidateRequest request) {
        knowledgeRuleService.list(workspaceId);
        KnowledgeRuleCandidateCommand command = request.command();
        String payload = encode(command);
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!COMMAND_TYPE.equals(existing.commandType()) || !payload.equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT",
                        "同一 AI 请求不能生成不同的规则候选，请重新发起请求", Map.of());
            }
            return new KnowledgeRuleCandidateView(existing.id(), existing.status(), command, existing.expiresAt(), null);
        }
        UUID id = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, COMMAND_TYPE, request.idempotencyKey(), payload, "", expiresAt));
        return new KnowledgeRuleCandidateView(id, READY, command, expiresAt, null);
    }

    @Transactional
    public KnowledgeRuleCandidateView execute(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null || !COMMAND_TYPE.equals(candidate.commandType())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "规则候选不存在", Map.of());
        }
        approvals.require(candidate);
        KnowledgeRuleCandidateCommand command = decode(candidate.commandPayload());
        if (EXECUTED.equals(candidate.status())) {
            return new KnowledgeRuleCandidateView(candidate.id(), EXECUTED, command, candidate.expiresAt(), null);
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE", "规则候选已过期或状态已变化，请重新生成", Map.of());
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED", "规则候选状态已变化，请刷新后重试", Map.of());
        }
        KnowledgeRuleView rule = knowledgeRuleService.createFromAgent(workspaceId, command.title(), command.content());
        mapper.markExecuted(workspaceId, candidateId);
        return new KnowledgeRuleCandidateView(candidate.id(), EXECUTED, command, candidate.expiresAt(), rule);
    }

    private String encode(KnowledgeRuleCandidateCommand command) {
        return encodeText(command.title()) + "|" + encodeText(command.content());
    }

    private KnowledgeRuleCandidateCommand decode(String payload) {
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 2) throw new IllegalStateException("规则候选数据无法解析");
        return new KnowledgeRuleCandidateCommand(decodeText(parts[0]), decodeText(parts[1]));
    }

    private String encodeText(String value) {
        return Base64.getUrlEncoder().encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }

    private String decodeText(String value) {
        return new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8);
    }
}
