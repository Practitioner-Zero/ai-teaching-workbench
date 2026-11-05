package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CreateLessonMutationCandidateRequest;
import com.example.teachingworkbench.agent.api.AgentApiModels.LessonMutationCandidatePreview;
import com.example.teachingworkbench.agent.api.AgentApiModels.LessonMutationCandidateView;
import com.example.teachingworkbench.agent.api.AgentApiModels.LessonMutationCommand;
import com.example.teachingworkbench.agent.api.AgentApiModels.LessonMutationType;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CancelLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateLessonRequest;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentLessonMutationCandidateService {
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";
    private static final String COMMAND_TYPE_PREFIX = "LESSON_MUTATION_";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final WorkbenchService workbenchService;

    public AgentLessonMutationCandidateService(AgentCandidateMapper mapper, WorkbenchService workbenchService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional
    public LessonMutationCandidateView create(UUID workspaceId, CreateLessonMutationCandidateRequest request) {
        validate(request.command());
        String payload = encode(request.command());
        String commandType = commandType(request.command().type());
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!commandType.equals(existing.commandType()) || !payload.equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT",
                        "同一 AI 请求不能生成不同的课程变更候选，请重新发起请求", Map.of());
            }
            return new LessonMutationCandidateView(existing.id(), existing.status(), preview(workspaceId, request.command()), existing.expiresAt(), null);
        }
        LessonMutationCandidatePreview preview = preview(workspaceId, request.command());
        UUID id = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, commandType, request.idempotencyKey(), payload, "", expiresAt));
        return new LessonMutationCandidateView(id, READY, preview, expiresAt, null);
    }

    @Transactional
    public LessonMutationCandidateView execute(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null || !candidate.commandType().startsWith(COMMAND_TYPE_PREFIX)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "课程变更候选不存在", Map.of());
        }
        approvals.require(candidate);
        LessonMutationCommand command = decode(candidate.commandPayload());
        if (EXECUTED.equals(candidate.status())) {
            return new LessonMutationCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), null);
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE", "课程变更候选已过期或状态已变化，请重新生成", Map.of());
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED", "课程变更候选状态已变化，请刷新后重试", Map.of());
        }
        LessonView executed = switch (command.type()) {
            case UPDATE -> workbenchService.updateLesson(workspaceId, command.lessonId(), updateRequest(command));
            case CANCEL -> workbenchService.cancelLesson(workspaceId, command.lessonId(), new CancelLessonRequest(command.expectedVersion(), command.reason()));
        };
        mapper.markExecuted(workspaceId, candidateId);
        return new LessonMutationCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), executed);
    }

    private LessonMutationCandidatePreview preview(UUID workspaceId, LessonMutationCommand command) {
        LessonView before = workbenchService.getLesson(workspaceId, command.lessonId());
        if (command.type() == LessonMutationType.CANCEL) {
            workbenchService.requireEditableLessonCandidate(workspaceId, command.lessonId(), command.expectedVersion());
            return new LessonMutationCandidatePreview(command.type(), before, null, command.reason());
        }
        LessonSchedulePreview after = workbenchService.previewLessonUpdate(workspaceId, command.lessonId(), updateRequest(command));
        return new LessonMutationCandidatePreview(command.type(), before, after, null);
    }

    private UpdateLessonRequest updateRequest(LessonMutationCommand command) {
        return new UpdateLessonRequest(command.expectedVersion(), command.subjectId(), command.lessonType(), command.participantIds(),
                command.plannedStartAt(), command.plannedDurationMinutes());
    }

    private void validate(LessonMutationCommand command) {
        if (command.type() == LessonMutationType.CANCEL) {
            if (blank(command.reason())) throw invalid();
            return;
        }
        if (command.subjectId() == null || command.lessonType() == null || command.participantIds() == null || command.participantIds().isEmpty()
                || command.plannedStartAt() == null || command.plannedDurationMinutes() == null || command.plannedDurationMinutes() <= 0) {
            throw invalid();
        }
    }

    private ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LESSON_MUTATION_CANDIDATE", "课程变更候选缺少必要信息，请补充后重试", Map.of());
    }

    private String commandType(LessonMutationType type) {
        return COMMAND_TYPE_PREFIX + type.name();
    }

    private String encode(LessonMutationCommand command) {
        String participants = command.participantIds() == null ? "" : command.participantIds().stream().map(UUID::toString).sorted().reduce((left, right) -> left + "," + right).orElse("");
        return String.join("|", command.type().name(), command.lessonId().toString(), String.valueOf(command.expectedVersion()),
                nullableUuid(command.subjectId()), command.lessonType() == null ? "" : command.lessonType().name(), participants,
                command.plannedStartAt() == null ? "" : command.plannedStartAt().toString(), command.plannedDurationMinutes() == null ? "" : command.plannedDurationMinutes().toString(),
                encodeText(command.reason()));
    }

    private LessonMutationCommand decode(String payload) {
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 9) throw new IllegalStateException("课程变更候选数据无法解析");
        List<UUID> participants = parts[5].isBlank() ? List.of() : Arrays.stream(parts[5].split(",")).map(UUID::fromString).toList();
        return new LessonMutationCommand(LessonMutationType.valueOf(parts[0]), UUID.fromString(parts[1]), Long.parseLong(parts[2]),
                parts[3].isBlank() ? null : UUID.fromString(parts[3]), parts[4].isBlank() ? null : com.example.teachingworkbench.compensation.domain.LessonType.valueOf(parts[4]),
                participants, parts[6].isBlank() ? null : OffsetDateTime.parse(parts[6]), parts[7].isBlank() ? null : Integer.valueOf(parts[7]), decodeText(parts[8]));
    }

    private String nullableUuid(UUID value) { return value == null ? "" : value.toString(); }
    private String encodeText(String value) { return value == null ? "" : Base64.getUrlEncoder().encodeToString(value.getBytes(StandardCharsets.UTF_8)); }
    private String decodeText(String value) { return value.isBlank() ? null : new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8); }
    private boolean blank(String value) { return value == null || value.isBlank(); }
}
