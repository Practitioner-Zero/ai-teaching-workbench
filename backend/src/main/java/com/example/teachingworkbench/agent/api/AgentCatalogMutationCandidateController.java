package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentCatalogMutationCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/catalog-mutation-candidates")
public class AgentCatalogMutationCandidateController {
    private final AgentCatalogMutationCandidateService service;

    public AgentCatalogMutationCandidateController(AgentCatalogMutationCandidateService service) {
        this.service = service;
    }

    @PostMapping
    public AgentApiModels.CatalogMutationCandidateView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateCatalogMutationCandidateRequest request) {
        return service.create(workspaceId, request);
    }

    @PostMapping("/{candidateId}/execute")
    public AgentApiModels.CatalogMutationCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID candidateId) {
        return service.execute(workspaceId, candidateId);
    }
}
