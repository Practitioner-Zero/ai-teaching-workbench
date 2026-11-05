package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CreateLessonCandidateRequest;
import com.example.teachingworkbench.agent.api.AgentApiModels.LessonCandidateView;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonView;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.example.teachingworkbench.compensation.domain.LessonType;

@Service
public class AgentCandidateService {
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final WorkbenchService workbenchService;
    public AgentCandidateService(
            AgentCandidateMapper mapper,
            WorkbenchService workbenchService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional
    public LessonCandidateView createLessonCandidate(UUID workspaceId, CreateLessonCandidateRequest request) {
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!encode(request.command()).equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT", "同一 AI 请求不能生成不同的排课候选，请重新发起请求",
                        Map.of("candidateId", existing.id()));
            }
            return new LessonCandidateView(existing.id(), existing.status(), preview(workspaceId, request.command()), existing.expiresAt(), null);
        }
        LessonSchedulePreview preview = workbenchService.previewLesson(workspaceId, request.command());
        UUID id = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, "CREATE_LESSON", request.idempotencyKey(),
                encode(request.command()), "", expiresAt));
        return new LessonCandidateView(id, READY, preview, expiresAt, null);
    }

    private LessonSchedulePreview preview(UUID workspaceId, CreateLessonRequest command) {
        return workbenchService.previewLesson(workspaceId, command);
    }

    @Transactional
    public LessonCandidateView executeLessonCandidate(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = requireCandidate(workspaceId, candidateId);
        if (!"CREATE_LESSON".equals(candidate.commandType())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_TYPE_MISMATCH", "候选命令类型不匹配，请刷新后重试", Map.of());
        }
        approvals.require(candidate);
        CreateLessonRequest command = command(candidate);
        if (EXECUTED.equals(candidate.status())) {
            LessonView lesson = workbenchService.createLesson(workspaceId, candidate.idempotencyKey(), command);
            return new LessonCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), lesson);
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE", "排课候选已过期或状态已变化，请重新生成",
                    Map.of("status", candidate.status()));
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED", "排课候选状态已变化，请刷新后重试", Map.of());
        }
        LessonView lesson = workbenchService.createLesson(workspaceId, candidate.idempotencyKey(), command);
        mapper.markExecuted(workspaceId, candidateId);
        return new LessonCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), lesson);
    }

    private AgentCandidateMapper.CandidateRow requireCandidate(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "排课候选不存在", Map.of("candidateId", candidateId));
        }
        return candidate;
    }

    private CreateLessonRequest command(AgentCandidateMapper.CandidateRow candidate) {
        String[] parts = candidate.commandPayload().split("\\|", -1);
        if (parts.length != 5) {
            throw new IllegalStateException("候选命令数据无法解析");
        }
        List<UUID> participantIds = parts[2].isBlank() ? List.of()
                : Arrays.stream(parts[2].split(",")).map(UUID::fromString).toList();
        return new CreateLessonRequest(UUID.fromString(parts[0]), LessonType.valueOf(parts[1]), participantIds,
                OffsetDateTime.parse(parts[3]), Integer.parseInt(parts[4]));
    }

    private String encode(CreateLessonRequest command) {
        return command.subjectId() + "|" + command.lessonType().name() + "|"
                + command.participantIds().stream().map(UUID::toString).sorted().reduce((left, right) -> left + "," + right).orElse("")
                + "|" + command.plannedStartAt() + "|" + command.plannedDurationMinutes();
    }
}
