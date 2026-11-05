package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentLessonMutationCandidateService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/lesson-mutation-candidates")
public class AgentLessonMutationCandidateController {
    private final AgentLessonMutationCandidateService service;

    public AgentLessonMutationCandidateController(AgentLessonMutationCandidateService service) {
        this.service = service;
    }

    @PostMapping
    public AgentApiModels.LessonMutationCandidateView create(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.CreateLessonMutationCandidateRequest request) {
        return service.create(workspaceId, request);
    }

    @PostMapping("/{candidateId}/execute")
    public AgentApiModels.LessonMutationCandidateView execute(
            @PathVariable UUID workspaceId,
            @PathVariable UUID candidateId) {
        return service.execute(workspaceId, candidateId);
    }
}
