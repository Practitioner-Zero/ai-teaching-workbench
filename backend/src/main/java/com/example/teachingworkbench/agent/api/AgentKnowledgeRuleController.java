package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentKnowledgeRuleService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/knowledge-rules")
public class AgentKnowledgeRuleController {
    private final AgentKnowledgeRuleService service;

    public AgentKnowledgeRuleController(AgentKnowledgeRuleService service) {
        this.service = service;
    }

    @GetMapping
    public List<AgentApiModels.KnowledgeRuleView> list(@PathVariable UUID workspaceId) {
        return service.list(workspaceId);
    }

    @PostMapping
    public AgentApiModels.KnowledgeRuleView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateKnowledgeRuleRequest request) {
        return service.create(workspaceId, request);
    }

    @PatchMapping("/{ruleId}")
    public AgentApiModels.KnowledgeRuleView update(
            @PathVariable UUID workspaceId,
            @PathVariable UUID ruleId,
            @Valid @RequestBody AgentApiModels.UpdateKnowledgeRuleRequest request) {
        return service.update(workspaceId, ruleId, request);
    }
}
