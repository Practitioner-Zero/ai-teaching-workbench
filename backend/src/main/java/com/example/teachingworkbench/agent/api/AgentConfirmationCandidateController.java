package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentConfirmationCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates")
public class AgentConfirmationCandidateController {
    private final AgentConfirmationCandidateService service;

    public AgentConfirmationCandidateController(AgentConfirmationCandidateService service) {
        this.service = service;
    }

    @PostMapping("/{lessonId}")
    public AgentApiModels.ConfirmationCandidateView create(
            @PathVariable UUID workspaceId,
            @PathVariable UUID lessonId,
            @Valid @RequestBody AgentApiModels.CreateConfirmationCandidateRequest request) {
        return service.create(workspaceId, lessonId, request);
    }

    @PostMapping("/{lessonId}/{candidateId}/execute")
    public AgentApiModels.ConfirmationCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID lessonId,
            @PathVariable UUID candidateId) {
        return service.execute(workspaceId, lessonId, candidateId);
    }
}
