package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CreateKnowledgeRuleRequest;
import com.example.teachingworkbench.agent.api.AgentApiModels.KnowledgeRuleView;
import com.example.teachingworkbench.agent.api.AgentApiModels.UpdateKnowledgeRuleRequest;
import com.example.teachingworkbench.agent.persistence.AgentKnowledgeRuleMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentKnowledgeRuleService {
    private static final String ACTIVE = "ACTIVE";
    private static final String MANUAL = "MANUAL";

    private final AgentKnowledgeRuleMapper mapper;
    private final WorkbenchService workbenchService;

    public AgentKnowledgeRuleService(AgentKnowledgeRuleMapper mapper, WorkbenchService workbenchService) {
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional(readOnly = true)
    public List<KnowledgeRuleView> list(UUID workspaceId) {
        requireWorkspace(workspaceId);
        return mapper.findAll(workspaceId).stream().map(this::toView).toList();
    }

    @Transactional
    public KnowledgeRuleView create(UUID workspaceId, CreateKnowledgeRuleRequest request) {
        requireWorkspace(workspaceId);
        UUID id = UUID.randomUUID();
        mapper.insert(new AgentKnowledgeRuleMapper.KnowledgeRuleInsert(
                id, workspaceId, normalize(request.title()), normalize(request.content()), MANUAL, ACTIVE));
        return require(workspaceId, id);
    }

    @Transactional
    public KnowledgeRuleView update(UUID workspaceId, UUID ruleId, UpdateKnowledgeRuleRequest request) {
        requireWorkspace(workspaceId);
        require(workspaceId, ruleId);
        mapper.update(new AgentKnowledgeRuleMapper.KnowledgeRuleUpdate(
                ruleId, workspaceId, normalize(request.title()), normalize(request.content()), request.status()));
        return require(workspaceId, ruleId);
    }

    KnowledgeRuleView createFromAgent(UUID workspaceId, String title, String content) {
        UUID id = UUID.randomUUID();
        mapper.insert(new AgentKnowledgeRuleMapper.KnowledgeRuleInsert(id, workspaceId, normalize(title), normalize(content), "AGENT", ACTIVE));
        return require(workspaceId, id);
    }

    private KnowledgeRuleView require(UUID workspaceId, UUID ruleId) {
        AgentKnowledgeRuleMapper.KnowledgeRuleRow row = mapper.find(workspaceId, ruleId);
        if (row == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "KNOWLEDGE_RULE_NOT_FOUND", "规则条目不存在", Map.of("ruleId", ruleId));
        }
        return toView(row);
    }

    private KnowledgeRuleView toView(AgentKnowledgeRuleMapper.KnowledgeRuleRow row) {
        return new KnowledgeRuleView(row.id(), row.title(), row.content(), row.source(), row.status(), row.createdAt(), row.updatedAt());
    }

    private void requireWorkspace(UUID workspaceId) {
        workbenchService.getBootstrap(workspaceId);
    }

    private String normalize(String value) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "KNOWLEDGE_RULE_REQUIRED", "规则标题和内容不能为空", Map.of());
        }
        return normalized;
    }
}
