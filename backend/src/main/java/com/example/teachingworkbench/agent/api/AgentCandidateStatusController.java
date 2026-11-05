package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentCandidateStatusService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/candidates")
public class AgentCandidateStatusController {
    private final AgentCandidateStatusService service;

    public AgentCandidateStatusController(AgentCandidateStatusService service) {
        this.service = service;
    }

    @GetMapping("/{candidateId}/status")
    public AgentCandidateStatusService.CandidateStatusView status(@PathVariable UUID workspaceId, @PathVariable UUID candidateId) {
        return service.find(workspaceId, candidateId);
    }
}
