package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentRecurringScheduleCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates")
public class AgentRecurringScheduleCandidateController {
    private final AgentRecurringScheduleCandidateService service;

    public AgentRecurringScheduleCandidateController(AgentRecurringScheduleCandidateService service) {
        this.service = service;
    }

    @PostMapping
    public AgentApiModels.RecurringScheduleCandidateView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateRecurringScheduleCandidateRequest request) {
        return service.create(workspaceId, request);
    }

    @PostMapping("/{candidateId}/execute")
    public AgentApiModels.RecurringScheduleCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID candidateId) {
        return service.execute(workspaceId, candidateId);
    }
}
