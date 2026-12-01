package com.example.teachingworkbench.agent.application;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentCandidateStatusService {
    private final AgentCandidateMapper mapper;

    public AgentCandidateStatusService(AgentCandidateMapper mapper) {
        this.mapper = mapper;
    }

    @Transactional(readOnly = true)
    public CandidateStatusView find(UUID workspaceId, UUID candidateId) {
        var row = mapper.find(workspaceId, candidateId);
        if (row == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "没有找到这项操作，请重新准备", Map.of());
        }
        String kind = switch (row.commandType()) {
            case "CREATE_LESSON" -> "LESSON";
            case "CONFIRM_LESSON" -> "CONFIRMATION";
            case "CREATE_RECURRING_SCHEDULE" -> "RECURRING";
            case "KNOWLEDGE_RULE_CREATE" -> "KNOWLEDGE_RULE";
            case "CATALOG_CREATE_STUDENT", "CATALOG_UPDATE_STUDENT", "CATALOG_CREATE_SUBJECT", "CATALOG_UPDATE_SUBJECT" -> "CATALOG";
            case "LESSON_MUTATION_UPDATE", "LESSON_MUTATION_CANCEL" -> "LESSON_MUTATION";
            default -> throw new IllegalStateException("Unknown candidate command type");
        };
        String status = switch (row.status()) {
            case "EXECUTED" -> "EXECUTED";
            case "EXECUTING" -> "EXECUTING";
            case "READY_FOR_CONFIRMATION" -> row.expiresAt() == null || !row.expiresAt().isAfter(OffsetDateTime.now())
                    ? "EXPIRED" : "READY_FOR_CONFIRMATION";
            default -> throw new IllegalStateException("Unknown candidate status");
        };
        UUID createdStudentId = "CATALOG_CREATE_STUDENT".equals(row.commandType()) && "EXECUTED".equals(status)
                ? row.executedEntityId() : null;
        return new CandidateStatusView(row.id(), kind, status, row.expiresAt(), createdStudentId);
    }

    public record CandidateStatusView(UUID id, String kind, String status, OffsetDateTime expiresAt,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) UUID createdStudentId) {}
}
