package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CreateRecurringScheduleCandidateRequest;
import com.example.teachingworkbench.agent.api.AgentApiModels.RecurringScheduleCandidatePreview;
import com.example.teachingworkbench.agent.api.AgentApiModels.RecurringScheduleCandidateView;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.BootstrapResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentRef;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectRef;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentRecurringScheduleCandidateService {
    private static final String COMMAND_TYPE = "CREATE_RECURRING_SCHEDULE";
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final WorkbenchService workbenchService;

    public AgentRecurringScheduleCandidateService(AgentCandidateMapper mapper, WorkbenchService workbenchService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional
    public RecurringScheduleCandidateView create(UUID workspaceId, CreateRecurringScheduleCandidateRequest request) {
        String payload = encode(request.command());
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!COMMAND_TYPE.equals(existing.commandType()) || !payload.equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT",
                        "同一 AI 请求不能生成不同的周期排课候选，请重新发起请求", Map.of("candidateId", existing.id()));
            }
            return new RecurringScheduleCandidateView(existing.id(), existing.status(), preview(workspaceId, request.command()),
                    existing.expiresAt(), null);
        }
        RecurringScheduleCandidatePreview preview = preview(workspaceId, request.command());
        UUID id = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, COMMAND_TYPE, request.idempotencyKey(), payload, "", expiresAt));
        return new RecurringScheduleCandidateView(id, READY, preview, expiresAt, null);
    }

    @Transactional
    public RecurringScheduleCandidateView execute(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = requireCandidate(workspaceId, candidateId);
        approvals.require(candidate);
        RecurringScheduleRequest command = command(candidate.commandPayload());
        if (EXECUTED.equals(candidate.status())) {
            RecurringScheduleResponse response = workbenchService.createRecurringSchedule(workspaceId, candidate.idempotencyKey(), command);
            return new RecurringScheduleCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), response);
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE",
                    "周期排课候选已过期或状态已变化，请重新生成", Map.of("status", candidate.status()));
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED",
                    "周期排课候选状态已变化，请刷新后重试", Map.of());
        }
        RecurringScheduleResponse response = workbenchService.createRecurringSchedule(workspaceId, candidate.idempotencyKey(), command);
        mapper.markExecuted(workspaceId, candidateId);
        return new RecurringScheduleCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), response);
    }

    private RecurringScheduleCandidatePreview preview(UUID workspaceId, RecurringScheduleRequest command) {
        RecurringSchedulePreview schedule = workbenchService.previewRecurringSchedule(workspaceId, command);
        BootstrapResponse bootstrap = workbenchService.getBootstrap(workspaceId);
        SubjectRef subject = bootstrap.subjects().stream()
                .filter(item -> item.id().equals(command.subjectId()))
                .findFirst()
                .map(item -> new SubjectRef(item.id(), item.name()))
                .orElseThrow();
        List<StudentRef> participants = command.participantIds().stream().map(id -> bootstrap.students().stream()
                        .filter(item -> item.id().equals(id)).findFirst()
                        .map(item -> new StudentRef(item.id(), item.displayName()))
                        .orElseThrow())
                .toList();
        return new RecurringScheduleCandidatePreview(subject, command.lessonType(), participants, schedule);
    }

    private AgentCandidateMapper.CandidateRow requireCandidate(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "周期排课候选不存在", Map.of("candidateId", candidateId));
        }
        if (!COMMAND_TYPE.equals(candidate.commandType())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_TYPE_MISMATCH", "候选命令类型不匹配，请刷新后重试", Map.of());
        }
        return candidate;
    }

    private String encode(RecurringScheduleRequest command) {
        String participants = command.participantIds().stream().map(UUID::toString).sorted()
                .reduce((left, right) -> left + "," + right).orElse("");
        String weekdays = command.weekdays().stream().distinct().sorted().map(String::valueOf)
                .reduce((left, right) -> left + "," + right).orElse("");
        return command.subjectId() + "|" + command.lessonType().name() + "|" + participants + "|"
                + command.effectiveFrom() + "|" + command.effectiveUntil() + "|" + command.plannedStartTime() + "|"
                + command.plannedDurationMinutes() + "|" + weekdays;
    }

    private RecurringScheduleRequest command(String payload) {
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 8) throw new IllegalStateException("周期排课候选数据无法解析");
        List<UUID> participantIds = parts[2].isBlank() ? List.of()
                : Arrays.stream(parts[2].split(",")).map(UUID::fromString).toList();
        List<Integer> weekdays = parts[7].isBlank() ? List.of()
                : Arrays.stream(parts[7].split(",")).map(Integer::parseInt).toList();
        return new RecurringScheduleRequest(UUID.fromString(parts[0]), LessonType.valueOf(parts[1]), participantIds,
                LocalDate.parse(parts[3]), LocalDate.parse(parts[4]), LocalTime.parse(parts[5]),
                Integer.parseInt(parts[6]), weekdays);
    }
}
