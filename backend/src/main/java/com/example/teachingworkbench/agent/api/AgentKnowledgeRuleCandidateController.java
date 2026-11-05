package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentKnowledgeRuleCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/knowledge-rule-candidates")
public class AgentKnowledgeRuleCandidateController {
    private final AgentKnowledgeRuleCandidateService service;

    public AgentKnowledgeRuleCandidateController(AgentKnowledgeRuleCandidateService service) {
        this.service = service;
    }

    @PostMapping
    public AgentApiModels.KnowledgeRuleCandidateView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateKnowledgeRuleCandidateRequest request) {
        return service.create(workspaceId, request);
    }

    @PostMapping("/{candidateId}/execute")
    public AgentApiModels.KnowledgeRuleCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID candidateId) {
        return service.execute(workspaceId, candidateId);
    }
}
