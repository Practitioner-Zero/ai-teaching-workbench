package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/lesson-candidates")
public class AgentCandidateController {
    private final AgentCandidateService service;

    public AgentCandidateController(AgentCandidateService service) {
        this.service = service;
    }

    @PostMapping
    public AgentApiModels.LessonCandidateView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateLessonCandidateRequest request) {
        return service.createLessonCandidate(workspaceId, request);
    }

    @PostMapping("/{candidateId}/execute")
    public AgentApiModels.LessonCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID candidateId) {
        return service.executeLessonCandidate(workspaceId, candidateId);
    }
}
