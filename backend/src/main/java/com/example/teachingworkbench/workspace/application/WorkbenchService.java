package com.example.teachingworkbench.workspace.application;

import com.example.teachingworkbench.compensation.domain.BaseSalaryCandidate;
import com.example.teachingworkbench.compensation.domain.CompensationBlockReason;
import com.example.teachingworkbench.compensation.domain.CompensationCalculator;
import com.example.teachingworkbench.compensation.domain.CompensationRule;
import com.example.teachingworkbench.compensation.domain.LessonCompensationResult;
import com.example.teachingworkbench.compensation.domain.LessonFact;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.compensation.domain.RateBand;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.BootstrapRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.BootstrapResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateStudentRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateSubjectRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CompensationRuleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CompensationRuleView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CompensationRulesResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmBaseSalaryRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.AdjustPerformancePayRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.AdjustWorkHourRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CancelLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.EndRecurringScheduleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.DashboardCounts;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.DashboardResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.MonthSummary;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringConflictView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringOccurrenceView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SalaryMonthLessonDetail;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SalaryMonthResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.TodaySummary;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateStudentRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateSubjectRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonGroupRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateLessonGroupRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonGroupView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.WorkspaceView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels;
import com.example.teachingworkbench.workspace.persistence.CompensationRuleVersionEntity;
import com.example.teachingworkbench.workspace.persistence.CompensationRuleVersionRepository;
import com.example.teachingworkbench.workspace.persistence.LessonSessionEntity;
import com.example.teachingworkbench.workspace.persistence.LessonSessionRepository;
import com.example.teachingworkbench.workspace.persistence.LessonGroupEntity;
import com.example.teachingworkbench.workspace.persistence.LessonGroupRepository;
import com.example.teachingworkbench.workspace.persistence.RecurringScheduleEntity;
import com.example.teachingworkbench.workspace.persistence.RecurringScheduleRepository;
import com.example.teachingworkbench.workspace.persistence.StudentEntity;
import com.example.teachingworkbench.workspace.persistence.StudentRepository;
import com.example.teachingworkbench.workspace.persistence.SubjectEntity;
import com.example.teachingworkbench.workspace.persistence.SubjectRepository;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceEntity;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import com.example.teachingworkbench.workspace.persistence.WorkbenchCommandRepository;
import com.example.teachingworkbench.workspace.persistence.WorkbenchCommandRepository.GroupRateBandInsert;
import com.example.teachingworkbench.workspace.persistence.WorkbenchCommandRepository.OutcomePolicyInsert;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.ConfirmationDetails;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.ConfirmationIdentity;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.LessonRow;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.LessonTimeRange;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.MonthAggregate;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.OrderedWorkHour;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.RecalculationInput;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.RuleSnapshot;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.SalaryMonthRow;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository.TodayAggregate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class WorkbenchService {
    private static final String ACTIVE = "ACTIVE";
    private static final String SCHEDULED = "SCHEDULED";
    private static final String CONFIRMED = "CONFIRMED";
    private static final String CANCELLED = "CANCELLED";

    private final WorkbenchQueryRepository queryRepository;
    private final WorkbenchCommandRepository commandRepository;
    private final TeacherWorkspaceRepository workspaceRepository;
    private final StudentRepository studentRepository;
    private final SubjectRepository subjectRepository;
    private final CompensationRuleVersionRepository ruleRepository;
    private final LessonSessionRepository lessonRepository;
    private final RecurringScheduleRepository recurringScheduleRepository;
    private final LessonGroupRepository lessonGroupRepository;
    private final CompensationCalculator calculator = new CompensationCalculator();

    public WorkbenchService(
            WorkbenchQueryRepository queryRepository,
            WorkbenchCommandRepository commandRepository,
            TeacherWorkspaceRepository workspaceRepository,
            StudentRepository studentRepository,
            SubjectRepository subjectRepository,
            CompensationRuleVersionRepository ruleRepository,
            LessonSessionRepository lessonRepository,
            RecurringScheduleRepository recurringScheduleRepository,
            LessonGroupRepository lessonGroupRepository) {
        this.queryRepository = queryRepository;
        this.commandRepository = commandRepository;
        this.workspaceRepository = workspaceRepository;
        this.studentRepository = studentRepository;
        this.subjectRepository = subjectRepository;
        this.ruleRepository = ruleRepository;
        this.lessonRepository = lessonRepository;
        this.recurringScheduleRepository = recurringScheduleRepository;
        this.lessonGroupRepository = lessonGroupRepository;
    }

    @Transactional
    public BootstrapResponse bootstrap(String idempotencyKey, BootstrapRequest request) {
        return bootstrap(idempotencyKey, request, null);
    }

    @Transactional
    public BootstrapResponse bootstrap(String idempotencyKey, BootstrapRequest request, UUID ownerUserId) {
        validateIdempotencyKey(idempotencyKey);
        var existingByKey = workspaceRepository.findByBootstrapIdempotencyKey(idempotencyKey);
        if (existingByKey != null) {
            return getBootstrap(existingByKey.getId());
        }
        if (workspaceRepository.countByTeacherExternalId(request.teacherExternalId()) > 0) {
            throw conflict("WORKSPACE_ALREADY_EXISTS", "该教师工作区已存在",
                    Map.of("teacherExternalId", request.teacherExternalId()));
        }

        try {
            ZoneId.of(request.timezone());
        } catch (DateTimeException exception) {
            throw badRequest("TIMEZONE_INVALID", "时区必须是有效的 IANA 时区标识");
        }
        validateInitialRule(request.compensationRule());
        ensureUniqueSubjectNames(request);

        UUID workspaceId = UUID.randomUUID();
        TeacherWorkspaceEntity workspace = new TeacherWorkspaceEntity(
                workspaceId, request.teacherExternalId(), request.timezone(),
                request.weekStartsOn(), idempotencyKey);
        workspace.setOwnerUserId(ownerUserId);
        workspaceRepository.insert(workspace);

        for (var student : request.students()) {
            studentRepository.insert(new StudentEntity(
                    UUID.randomUUID(), workspaceId, student.displayName(),
                    normalizedOptional(student.grade()), normalizedOptional(student.disambiguationNote()), ACTIVE));
        }
        for (var subject : request.subjects()) {
            subjectRepository.insert(new SubjectEntity(UUID.randomUUID(), workspaceId, subject.name(), ACTIVE));
        }
        insertRule(workspace, request.compensationRule());
        return getBootstrap(workspaceId);
    }

    @Transactional(readOnly = true)
    public BootstrapResponse getBootstrap(UUID workspaceId) {
        WorkspaceView workspace = requireWorkspace(workspaceId);
        List<StudentView> students = queryRepository.findStudents(workspaceId);
        List<SubjectView> subjects = queryRepository.findSubjects(workspaceId);
        LocalDate today = LocalDate.now(ZoneId.of(workspace.timezone()));
        CompensationRuleView rule = queryRepository.findRuleViewAt(workspaceId, today)
                .orElseGet(() -> loadLatestRuleView(workspaceId));
        return new BootstrapResponse(workspace, students, subjects, rule);
    }

    @Transactional(readOnly = true)
    public CompensationRulesResponse listCompensationRules(UUID workspaceId) {
        requireWorkspace(workspaceId);
        return new CompensationRulesResponse(queryRepository.findRuleViews(workspaceId));
    }

    @Transactional
    public CompensationRuleView createCompensationRule(UUID workspaceId, CompensationRuleRequest request) {
        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        validateRule(request, false);
        CompensationRuleVersionEntity latest = ruleRepository.findLatest(workspaceId);
        if (latest == null) {
            throw notFound("COMPENSATION_RULE_NOT_FOUND", "薪资规则不存在",
                    Map.of("workspaceId", workspaceId));
        }
        if (!request.effectiveFrom().isAfter(latest.getEffectiveFrom())) {
            throw conflict("RULE_EFFECTIVE_DATE_NOT_AFTER_LATEST", "新规则生效月份必须晚于当前最新版本",
                    Map.of("latestEffectiveFrom", latest.getEffectiveFrom()));
        }
        if (queryRepository.hasWorkHoursOnOrAfter(workspaceId, request.effectiveFrom())) {
            throw conflict("RULE_CONFIRMED_HISTORY_EXISTS", "该月份已有确认课时，不能回填新的薪资规则",
                    Map.of("effectiveFrom", request.effectiveFrom()));
        }

        latest.closeAt(request.effectiveFrom().minusDays(1));
        ruleRepository.updateById(latest);
        CompensationRuleVersionEntity created = buildRule(
                workspace.getId(), latest.getVersionNumber() + 1, request);
        insertRule(created);
        return queryRepository.findRuleViews(workspaceId).stream()
                .filter(rule -> rule.id().equals(created.getId()))
                .findFirst()
                .orElseThrow();
    }

    @Transactional
    public StudentView createStudent(UUID workspaceId, CreateStudentRequest request) {
        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        StudentEntity student = new StudentEntity(
                UUID.randomUUID(), workspace.getId(), normalizedRequired(request.displayName()),
                normalizedOptional(request.grade()), normalizedOptional(request.disambiguationNote()), ACTIVE);
        studentRepository.insert(student);
        return toStudentView(student);
    }

    @Transactional
    public StudentView updateStudent(UUID workspaceId, UUID studentId, UpdateStudentRequest request) {
        requireWorkspace(workspaceId);
        StudentEntity student = studentRepository.findByIdAndWorkspaceId(studentId, workspaceId);
        if (student == null) {
            throw notFound("STUDENT_NOT_FOUND", "学生不存在", Map.of("studentId", studentId));
        }
        student.update(normalizedRequired(request.displayName()),
                normalizedOptional(request.grade()), normalizedOptional(request.disambiguationNote()), request.status().name());
        studentRepository.updateById(student);
        return toStudentView(student);
    }

    @Transactional
    public SubjectView createSubject(UUID workspaceId, CreateSubjectRequest request) {
        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        String name = normalizedRequired(request.name());
        ensureSubjectNameAvailable(workspaceId, name, null);
        try {
            SubjectEntity subject = new SubjectEntity(UUID.randomUUID(), workspace.getId(), name, ACTIVE);
            subjectRepository.insert(subject);
            return toSubjectView(subject);
        } catch (DataIntegrityViolationException exception) {
            throw conflict("SUBJECT_NAME_DUPLICATED", "科目名称不能重复", Map.of("name", name));
        }
    }

    @Transactional
    public SubjectView updateSubject(UUID workspaceId, UUID subjectId, UpdateSubjectRequest request) {
        requireWorkspace(workspaceId);
        SubjectEntity subject = subjectRepository.findByIdAndWorkspaceId(subjectId, workspaceId);
        if (subject == null) {
            throw notFound("SUBJECT_NOT_FOUND", "科目不存在", Map.of("subjectId", subjectId));
        }
        String name = normalizedRequired(request.name());
        ensureSubjectNameAvailable(workspaceId, name, subjectId);
        subject.update(name, request.status().name());
        try {
            subjectRepository.updateById(subject);
        } catch (DataIntegrityViolationException exception) {
            throw conflict("SUBJECT_NAME_DUPLICATED", "科目名称不能重复", Map.of("name", name));
        }
        return toSubjectView(subject);
    }

    @Transactional(readOnly = true)
    public List<LessonGroupView> listLessonGroups(UUID workspaceId) {
        requireWorkspace(workspaceId);
        return queryRepository.findLessonGroups(workspaceId);
    }

    @Transactional
    public LessonGroupView createLessonGroup(UUID workspaceId, CreateLessonGroupRequest request) {
        requireWorkspace(workspaceId);
        String name = normalizedRequired(request.name());
        ensureLessonGroupNameAvailable(workspaceId, name, null);
        List<UUID> studentIds = normalizedGroupStudentIds(request.studentIds());
        List<StudentEntity> groupStudents = requireActiveStudents(workspaceId, studentIds);
        validateGroupGrades(groupStudents, "常用班组");
        LessonGroupEntity entity = new LessonGroupEntity(UUID.randomUUID(), workspaceId, name, ACTIVE);
        try {
            lessonGroupRepository.insert(entity);
            commandRepository.replaceLessonGroupMembers(entity.getId(), studentIds);
        } catch (DataIntegrityViolationException exception) {
            throw conflict("LESSON_GROUP_NAME_DUPLICATED", "常用班组名称不能重复", Map.of("name", name));
        }
        return requireLessonGroupView(workspaceId, entity.getId());
    }

    @Transactional
    public LessonGroupView updateLessonGroup(UUID workspaceId, UUID groupId, UpdateLessonGroupRequest request) {
        LessonGroupEntity entity = lessonGroupRepository.findByIdAndWorkspaceId(groupId, workspaceId);
        if (entity == null) {
            throw notFound("LESSON_GROUP_NOT_FOUND", "常用班组不存在", Map.of("groupId", groupId));
        }
        String name = normalizedRequired(request.name());
        ensureLessonGroupNameAvailable(workspaceId, name, groupId);
        List<UUID> studentIds = normalizedGroupStudentIds(request.studentIds());
        List<StudentEntity> groupStudents = requireActiveStudents(workspaceId, studentIds);
        validateGroupGrades(groupStudents, "常用班组");
        entity.update(name, request.status().name());
        try {
            lessonGroupRepository.updateById(entity);
            commandRepository.replaceLessonGroupMembers(groupId, studentIds);
        } catch (DataIntegrityViolationException exception) {
            throw conflict("LESSON_GROUP_NAME_DUPLICATED", "常用班组名称不能重复", Map.of("name", name));
        }
        return requireLessonGroupView(workspaceId, groupId);
    }

    @Transactional
    public LessonGroupView archiveLessonGroup(UUID workspaceId, UUID groupId) {
        LessonGroupEntity entity = lessonGroupRepository.findByIdAndWorkspaceId(groupId, workspaceId);
        if (entity == null) {
            throw notFound("LESSON_GROUP_NOT_FOUND", "常用班组不存在", Map.of("groupId", groupId));
        }
        entity.update(entity.getName(), "ARCHIVED");
        lessonGroupRepository.updateById(entity);
        return requireLessonGroupView(workspaceId, groupId);
    }

    @Transactional
    public LessonView createLesson(UUID workspaceId, String idempotencyKey, CreateLessonRequest request) {
        validateIdempotencyKey(idempotencyKey);
        requireWorkspace(workspaceId);
        var existing = lessonRepository.findByWorkspaceIdAndIdempotencyKey(workspaceId, idempotencyKey);
        if (existing != null) {
            return requireLessonView(existing.getId());
        }

        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        ValidatedLessonDraft draft = validateLessonDraft(workspaceId, request);

        UUID lessonId = UUID.randomUUID();
        try {
            LessonSessionEntity lesson = new LessonSessionEntity(
                    lessonId, workspace.getId(), draft.subject().getId(), null, request.lessonType(), request.plannedStartAt(),
                    request.plannedDurationMinutes(), SCHEDULED, "MANUAL", idempotencyKey);
            lessonRepository.insert(lesson);
            draft.activeStudents().forEach(student -> commandRepository.insertLessonParticipant(lessonId, student.getId()));
        } catch (DataIntegrityViolationException exception) {
            throw conflict("IDEMPOTENCY_CONFLICT", "排课请求已被其他请求处理", Map.of());
        }
        return requireLessonView(lessonId);
    }

    @Transactional(readOnly = true)
    public WorkbenchApiModels.LessonSchedulePreview previewLesson(UUID workspaceId, CreateLessonRequest request) {
        requireWorkspace(workspaceId);
        ValidatedLessonDraft draft = validateLessonDraft(workspaceId, request);
        return new WorkbenchApiModels.LessonSchedulePreview(
                new WorkbenchApiModels.SubjectRef(draft.subject().getId(), draft.subject().getName()),
                request.lessonType(), draft.activeStudents().stream()
                        .map(student -> new WorkbenchApiModels.StudentRef(student.getId(), student.getDisplayName()))
                        .toList(),
                request.plannedStartAt(), request.plannedDurationMinutes());
    }

    @Transactional
    public LessonView updateLesson(UUID workspaceId, UUID lessonId, UpdateLessonRequest request) {
        LessonRow current = requireEditableLesson(workspaceId, lessonId, request.expectedVersion());
        SubjectEntity subject = requireActiveSubject(workspaceId, request.subjectId());
        List<UUID> participants = request.participantIds().stream().distinct().toList();
        validateParticipantCount(request.lessonType(), participants);
        List<StudentEntity> students = requireActiveStudents(workspaceId, participants);
        validateLessonGradeRules(request.lessonType(), subject, students);
        OffsetDateTime endAt = request.plannedStartAt().plusMinutes(request.plannedDurationMinutes());
        checkScheduleConflict(workspaceId, request.plannedStartAt(), endAt, lessonId);

        int updated = commandRepository.updateScheduledLesson(
                lessonId, workspaceId, request.expectedVersion(), request.subjectId(), request.lessonType(),
                request.plannedStartAt(), request.plannedDurationMinutes(), participants);
        if (updated == 0) {
            throw conflict("LESSON_VERSION_CONFLICT", "课程版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedVersion(), "actualVersion", current.version()));
        }
        return requireLessonView(lessonId);
    }

    @Transactional(readOnly = true)
    public LessonView getLesson(UUID workspaceId, UUID lessonId) {
        LessonRow row = requireLessonRow(workspaceId, lessonId);
        return requireLessonView(row.id());
    }

    @Transactional(readOnly = true)
    public WorkbenchApiModels.LessonSchedulePreview previewLessonUpdate(UUID workspaceId, UUID lessonId, UpdateLessonRequest request) {
        requireEditableLesson(workspaceId, lessonId, request.expectedVersion());
        SubjectEntity subject = requireActiveSubject(workspaceId, request.subjectId());
        List<UUID> participants = request.participantIds().stream().distinct().toList();
        validateParticipantCount(request.lessonType(), participants);
        List<StudentEntity> students = requireActiveStudents(workspaceId, participants);
        validateLessonGradeRules(request.lessonType(), subject, students);
        checkScheduleConflict(workspaceId, request.plannedStartAt(), request.plannedStartAt().plusMinutes(request.plannedDurationMinutes()), lessonId);
        return new WorkbenchApiModels.LessonSchedulePreview(new WorkbenchApiModels.SubjectRef(subject.getId(), subject.getName()), request.lessonType(), students.stream()
                .map(student -> new WorkbenchApiModels.StudentRef(student.getId(), student.getDisplayName())).toList(),
                request.plannedStartAt(), request.plannedDurationMinutes());
    }

    @Transactional(readOnly = true)
    public void requireEditableLessonCandidate(UUID workspaceId, UUID lessonId, long expectedVersion) {
        requireEditableLesson(workspaceId, lessonId, expectedVersion);
    }

    @Transactional
    public LessonView cancelLesson(UUID workspaceId, UUID lessonId, CancelLessonRequest request) {
        LessonRow current = requireEditableLesson(workspaceId, lessonId, request.expectedVersion());
        int updated = commandRepository.cancelScheduledLesson(
                lessonId, workspaceId, request.expectedVersion(), request.reason().trim());
        if (updated == 0) {
            throw conflict("LESSON_VERSION_CONFLICT", "课程版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedVersion(), "actualVersion", current.version()));
        }
        return requireLessonView(lessonId);
    }

    @Transactional(readOnly = true)
    public RecurringSchedulePreview previewRecurringSchedule(
            UUID workspaceId,
            RecurringScheduleRequest request) {
        WorkspaceView workspace = requireWorkspace(workspaceId);
        validateRecurringRequest(workspaceId, request);
        List<OffsetDateTime> starts = recurringStarts(request, ZoneId.of(workspace.timezone()));
        List<LessonTimeRange> ranges = queryRepository.findScheduleRanges(workspaceId, CANCELLED);
        List<RecurringConflictView> conflicts = new ArrayList<>();
        for (OffsetDateTime start : starts) {
            OffsetDateTime end = start.plusMinutes(request.plannedDurationMinutes());
            for (LessonTimeRange range : ranges) {
                OffsetDateTime existingEnd = range.startAt().plusMinutes(range.durationMinutes());
                if (start.isBefore(existingEnd) && range.startAt().isBefore(end)) {
                    conflicts.add(new RecurringConflictView(start, range.id(), range.startAt()));
                    break;
                }
            }
        }
        return new RecurringSchedulePreview(
                request.effectiveFrom(), request.effectiveUntil(), normalizedWeekdays(request.weekdays()),
                starts.size(), starts.stream()
                .map(start -> new RecurringOccurrenceView(start, request.plannedDurationMinutes())).toList(),
                conflicts);
    }

    @Transactional
    public RecurringScheduleResponse createRecurringSchedule(
            UUID workspaceId,
            String idempotencyKey,
            RecurringScheduleRequest request) {
        validateIdempotencyKey(idempotencyKey);
        var existingId = queryRepository.findRecurringScheduleId(workspaceId, idempotencyKey);
        if (existingId.isPresent()) {
            List<LessonView> existingLessons = queryRepository.findLessonIdsByRecurringSchedule(existingId.get())
                    .stream().map(this::requireLessonView).toList();
            return new RecurringScheduleResponse(existingId.get(), existingLessons.size(), existingLessons);
        }
        RecurringSchedulePreview preview = previewRecurringSchedule(workspaceId, request);
        if (!preview.conflicts().isEmpty()) {
            throw conflict("RECURRING_SCHEDULE_CONFLICT", "周期排课包含时间冲突，请调整后再创建",
                    Map.of("conflictCount", preview.conflicts().size(),
                            "conflictingLessonIds", preview.conflicts().stream()
                                    .map(RecurringConflictView::conflictingLessonId).distinct().toList()));
        }

        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        SubjectEntity subject = requireActiveSubject(workspaceId, request.subjectId());
        List<UUID> participantIds = request.participantIds().stream().distinct().toList();
        List<StudentEntity> students = requireActiveStudents(workspaceId, participantIds);
        UUID scheduleId = UUID.randomUUID();
        RecurringScheduleEntity schedule = new RecurringScheduleEntity(
                scheduleId, workspace.getId(), subject.getId(), request.lessonType(),
                recurrenceRule(normalizedWeekdays(request.weekdays())), request.plannedStartTime(),
                request.plannedDurationMinutes(), request.effectiveFrom(), request.effectiveUntil(),
                ACTIVE, idempotencyKey);
        recurringScheduleRepository.insert(schedule);
        students.forEach(student -> commandRepository.insertRecurringScheduleParticipant(scheduleId, student.getId()));

        List<UUID> lessonIds = new ArrayList<>();
        for (RecurringOccurrenceView occurrence : preview.occurrences()) {
            UUID lessonId = UUID.randomUUID();
            LessonSessionEntity lesson = new LessonSessionEntity(
                    lessonId, workspace.getId(), subject.getId(), schedule.getId(),
                    request.lessonType(), occurrence.plannedStartAt(),
                    request.plannedDurationMinutes(), SCHEDULED, "RECURRING", null);
            lessonRepository.insert(lesson);
            students.forEach(student -> commandRepository.insertLessonParticipant(lessonId, student.getId()));
            lessonIds.add(lessonId);
        }
        List<LessonView> lessons = lessonIds.stream().map(this::requireLessonView).toList();
        return new RecurringScheduleResponse(scheduleId, lessons.size(), lessons);
    }

    @Transactional
    public WorkbenchApiModels.EndRecurringScheduleResponse endRecurringSchedule(
            UUID workspaceId, UUID recurringScheduleId, EndRecurringScheduleRequest request) {
        WorkspaceView workspace = requireWorkspace(workspaceId);
        RecurringScheduleEntity schedule = recurringScheduleRepository.selectById(recurringScheduleId);
        if (schedule == null || !workspaceId.equals(schedule.getWorkspaceId())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "RECURRING_SCHEDULE_NOT_FOUND", "周期排课不存在");
        }
        if (!ACTIVE.equals(schedule.getStatus())) {
            throw conflict("RECURRING_SCHEDULE_ALREADY_ENDED", "该周期排课已经结束", Map.of());
        }
        if (request.effectiveUntil().isBefore(schedule.getEffectiveFrom())) {
            throw badRequest("RECURRING_END_DATE_INVALID", "结束日期不能早于周期排课开始日期");
        }
        if (commandRepository.endRecurringSchedule(workspaceId, recurringScheduleId, request.effectiveUntil()) == 0) {
            throw conflict("RECURRING_SCHEDULE_ALREADY_ENDED", "该周期排课已经结束", Map.of());
        }
        OffsetDateTime fromExclusive = request.effectiveUntil().plusDays(1)
                .atStartOfDay(ZoneId.of(workspace.timezone())).toOffsetDateTime();
        int cancelled = commandRepository.cancelFutureRecurringLessons(
                workspaceId, recurringScheduleId, fromExclusive, "周期排课已结束");
        return new WorkbenchApiModels.EndRecurringScheduleResponse(
                recurringScheduleId, request.effectiveUntil(), cancelled, "ENDED");
    }

    @Transactional(readOnly = true)
    public List<LessonView> listLessons(UUID workspaceId, OffsetDateTime from, OffsetDateTime to) {
        requireWorkspace(workspaceId);
        if (!from.isBefore(to)) {
            throw badRequest("INVALID_DATE_RANGE", "查询开始时间必须早于结束时间");
        }
        return queryRepository.findLessonIds(workspaceId, from, to).stream()
                .map(this::requireLessonView)
                .toList();
    }

    @Transactional
    public ConfirmationResponse confirmLesson(
            UUID workspaceId,
            UUID lessonId,
            String idempotencyKey,
            ConfirmLessonRequest request) {
        validateIdempotencyKey(idempotencyKey);
        var existingByKey = queryRepository.findConfirmationIdentity(workspaceId, idempotencyKey);
        if (existingByKey.isPresent()) {
            ConfirmationIdentity identity = existingByKey.get();
            if (!identity.lessonId().equals(lessonId)) {
                throw conflict("IDEMPOTENCY_KEY_REUSED", "幂等键已用于另一节课程", Map.of());
            }
            return loadConfirmationResponse(identity.confirmationId());
        }

        PreparedConfirmation prepared = prepareConfirmation(workspaceId, lessonId, request);
        LessonRow lesson = prepared.lesson();
        List<UUID> attendeeIds = prepared.attendeeIds();
        List<UUID> plannedParticipantIds = prepared.plannedParticipantIds();
        RuleSnapshot ruleSnapshot = prepared.ruleSnapshot();
        LessonCompensationResult result = prepared.result();
        YearMonth salaryMonth = prepared.salaryMonth();

        UUID confirmationId = UUID.randomUUID();
        boolean workHourPending = result.compensationBlocked()
                && (result.blockReason() == CompensationBlockReason.OUTCOME_POLICY_MISSING
                || result.blockReason() == CompensationBlockReason.MANUAL_THRESHOLD_CONFIRMATION_REQUIRED);
        commandRepository.insertConfirmation(
                confirmationId, workspaceId, lessonId, idempotencyKey, request.outcomeCode(),
                request.actualStartAt(), request.actualDurationMinutes(), plannedParticipantIds.size(),
                attendeeIds.size(), request.teacherConfirmedHeadcount(), request.note());
        commandRepository.insertConfirmationAttendees(confirmationId, attendeeIds);

        UUID workHourId = UUID.randomUUID();
        commandRepository.insertWorkHour(
                workHourId, workspaceId, lessonId, confirmationId, ruleSnapshot.id(), prepared.accountingAt(),
                salaryMonth, lesson.plannedDurationMinutes(), request.actualDurationMinutes(),
                result.countedMinutes(), result.obligationMinutes(), result.performanceMinutes(),
                workHourPending ? "PENDING" : ACTIVE);

        UUID payEntryId = UUID.randomUUID();
        Long hourlyRateFen = resolveHourlyRate(ruleSnapshot.rule(), lesson.lessonType(),
                result.billableHeadcount(), result.performanceMinutes(), result.compensationBlocked());
        String calculationStatus = result.compensationBlocked()
                ? "BLOCKED" : result.performanceMinutes() == 0 ? "NOT_APPLICABLE" : "CALCULATED";
        Long amountFen = result.compensationBlocked() ? null : result.performancePayFen();
        String blockReason = result.compensationBlocked() ? result.blockReason().name() : null;
        commandRepository.insertPerformancePay(
                payEntryId, workspaceId, lessonId, workHourId, ruleSnapshot.id(), lesson.lessonType(),
                result.billableHeadcount(), result.performanceMinutes(), hourlyRateFen, amountFen,
                calculationStatus, blockReason, ACTIVE);

        String lessonStatus = workHourPending ? "EXCEPTION_PENDING" : CONFIRMED;
        if (commandRepository.updateLessonStatus(lessonId, workspaceId, request.expectedVersion(), lessonStatus) == 0) {
            throw conflict("LESSON_VERSION_CONFLICT", "课程版本已变化，请刷新后重试",
                    Map.of("lessonId", lessonId, "expectedVersion", request.expectedVersion()));
        }

        refreshSalaryMonth(workspaceId, salaryMonth, ruleSnapshot.rule());
        return loadConfirmationResponse(confirmationId);
    }

    @Transactional(readOnly = true)
    public WorkbenchApiModels.ConfirmationPreview previewLessonConfirmation(
            UUID workspaceId,
            UUID lessonId,
            ConfirmLessonRequest request) {
        PreparedConfirmation prepared = prepareConfirmation(workspaceId, lessonId, request);
        Long hourlyRateFen = resolveHourlyRate(prepared.ruleSnapshot().rule(), prepared.lesson().lessonType(),
                prepared.result().billableHeadcount(), prepared.result().performanceMinutes(), prepared.result().compensationBlocked());
        String calculationStatus = prepared.result().compensationBlocked()
                ? "BLOCKED" : prepared.result().performanceMinutes() == 0 ? "NOT_APPLICABLE" : "CALCULATED";
        return new WorkbenchApiModels.ConfirmationPreview(
                requireLessonView(lessonId), request.outcomeCode(), request.actualDurationMinutes(), prepared.attendeeIds(),
                request.teacherConfirmedHeadcount(), prepared.result().countedMinutes(),
                prepared.result().obligationMinutes(), prepared.result().performanceMinutes(),
                new WorkbenchApiModels.PerformancePayView(null, calculationStatus, prepared.result().billableHeadcount(),
                        prepared.result().performanceMinutes(), hourlyRateFen,
                        prepared.result().compensationBlocked() ? null : prepared.result().performancePayFen(),
                        prepared.result().compensationBlocked() ? prepared.result().blockReason().name() : null, ACTIVE));
    }

    @Transactional(readOnly = true)
    public WorkbenchApiModels.BatchConfirmationPreviewResponse previewBatchConfirmation(
            UUID workspaceId,
            WorkbenchApiModels.BatchConfirmLessonsRequest request) {
        List<WorkbenchApiModels.BatchConfirmLessonItem> items = orderedBatchItems(workspaceId, request);
        Map<YearMonth, Integer> batchObligationMinutes = new java.util.HashMap<>();
        List<WorkbenchApiModels.BatchConfirmationPreview> previews = new ArrayList<>();

        for (WorkbenchApiModels.BatchConfirmLessonItem item : items) {
            PreparedConfirmation initial = prepareConfirmation(workspaceId, item.lessonId(), item.command());
            int accumulated = batchObligationMinutes.getOrDefault(initial.salaryMonth(), 0);
            PreparedConfirmation prepared = prepareConfirmation(
                    workspaceId, item.lessonId(), item.command(),
                    obligationUsedBefore(workspaceId, initial.salaryMonth(), initial.accountingAt(), item.lessonId()) + accumulated);
            batchObligationMinutes.merge(prepared.salaryMonth(), prepared.result().obligationMinutes(), Integer::sum);
            previews.add(new WorkbenchApiModels.BatchConfirmationPreview(
                    item.lessonId(), confirmationPreview(item.lessonId(), item.command(), prepared)));
        }
        return new WorkbenchApiModels.BatchConfirmationPreviewResponse(previews);
    }

    @Transactional
    public WorkbenchApiModels.BatchConfirmationResponse confirmBatchLessons(
            UUID workspaceId,
            String batchIdempotencyKey,
            WorkbenchApiModels.BatchConfirmLessonsRequest request) {
        validateIdempotencyKey(batchIdempotencyKey);
        List<WorkbenchApiModels.BatchConfirmLessonItem> items = orderedBatchItems(workspaceId, request);

        List<ConfirmationResponse> replayedConfirmations = new ArrayList<>();
        for (WorkbenchApiModels.BatchConfirmLessonItem item : items) {
            var existing = queryRepository.findConfirmationIdentity(
                    workspaceId, batchLessonIdempotencyKey(batchIdempotencyKey, item.lessonId()));
            if (existing.isEmpty()) {
                continue;
            }
            if (!existing.get().lessonId().equals(item.lessonId())) {
                throw conflict("IDEMPOTENCY_KEY_REUSED", "幂等键已用于另一节课程", Map.of());
            }
            replayedConfirmations.add(loadConfirmationResponse(existing.get().confirmationId()));
        }
        if (!replayedConfirmations.isEmpty()) {
            if (replayedConfirmations.size() != items.size()) {
                throw conflict("BATCH_IDEMPOTENCY_STATE_INCONSISTENT", "该批次存在不完整的历史确认，不能继续写入", Map.of());
            }
            return new WorkbenchApiModels.BatchConfirmationResponse(replayedConfirmations);
        }

        // 所有项目先完成确定性校验，任何失败都会阻止本批次写入。
        Map<YearMonth, Integer> batchObligationMinutes = new java.util.HashMap<>();
        for (WorkbenchApiModels.BatchConfirmLessonItem item : items) {
            PreparedConfirmation initial = prepareConfirmation(workspaceId, item.lessonId(), item.command());
            int accumulated = batchObligationMinutes.getOrDefault(initial.salaryMonth(), 0);
            PreparedConfirmation prepared = prepareConfirmation(
                    workspaceId, item.lessonId(), item.command(),
                    obligationUsedBefore(workspaceId, initial.salaryMonth(), initial.accountingAt(), item.lessonId()) + accumulated);
            batchObligationMinutes.merge(prepared.salaryMonth(), prepared.result().obligationMinutes(), Integer::sum);
        }

        List<ConfirmationResponse> confirmations = new ArrayList<>();
        for (WorkbenchApiModels.BatchConfirmLessonItem item : items) {
            confirmations.add(confirmLesson(
                    workspaceId, item.lessonId(), batchLessonIdempotencyKey(batchIdempotencyKey, item.lessonId()), item.command()));
        }
        return new WorkbenchApiModels.BatchConfirmationResponse(confirmations);
    }

    private List<WorkbenchApiModels.BatchConfirmLessonItem> orderedBatchItems(
            UUID workspaceId,
            WorkbenchApiModels.BatchConfirmLessonsRequest request) {
        requireWorkspace(workspaceId);
        Set<UUID> lessonIds = new HashSet<>();
        for (WorkbenchApiModels.BatchConfirmLessonItem item : request.items()) {
            if (!lessonIds.add(item.lessonId())) {
                throw badRequest("BATCH_CONFIRMATION_DUPLICATE_LESSON", "批量确认中不能重复选择同一节课程");
            }
        }
        return request.items().stream()
                .sorted(Comparator.comparing((WorkbenchApiModels.BatchConfirmLessonItem item) ->
                                requireLessonRow(workspaceId, item.lessonId()).plannedStartAt())
                        .thenComparing(item -> item.lessonId().toString()))
                .toList();
    }

    private WorkbenchApiModels.ConfirmationPreview confirmationPreview(
            UUID lessonId,
            ConfirmLessonRequest request,
            PreparedConfirmation prepared) {
        Long hourlyRateFen = resolveHourlyRate(prepared.ruleSnapshot().rule(), prepared.lesson().lessonType(),
                prepared.result().billableHeadcount(), prepared.result().performanceMinutes(), prepared.result().compensationBlocked());
        String calculationStatus = prepared.result().compensationBlocked()
                ? "BLOCKED" : prepared.result().performanceMinutes() == 0 ? "NOT_APPLICABLE" : "CALCULATED";
        return new WorkbenchApiModels.ConfirmationPreview(
                requireLessonView(lessonId), request.outcomeCode(), request.actualDurationMinutes(), prepared.attendeeIds(),
                request.teacherConfirmedHeadcount(), prepared.result().countedMinutes(),
                prepared.result().obligationMinutes(), prepared.result().performanceMinutes(),
                new WorkbenchApiModels.PerformancePayView(null, calculationStatus, prepared.result().billableHeadcount(),
                        prepared.result().performanceMinutes(), hourlyRateFen,
                        prepared.result().compensationBlocked() ? null : prepared.result().performancePayFen(),
                        prepared.result().compensationBlocked() ? prepared.result().blockReason().name() : null, ACTIVE));
    }

    private PreparedConfirmation prepareConfirmation(
            UUID workspaceId,
            UUID lessonId,
            ConfirmLessonRequest request) {
        return prepareConfirmation(workspaceId, lessonId, request, null);
    }

    private PreparedConfirmation prepareConfirmation(
            UUID workspaceId,
            UUID lessonId,
            ConfirmLessonRequest request,
            Integer obligationUsedBeforeOverride) {
        WorkspaceView workspace = requireWorkspace(workspaceId);
        LessonRow lesson = requireLessonRow(workspaceId, lessonId);
        if (CONFIRMED.equals(lesson.status()) || "EXCEPTION_PENDING".equals(lesson.status())) {
            throw conflict("LESSON_ALREADY_CONFIRMED", "该课程已经提交过课后确认",
                    Map.of("lessonId", lessonId));
        }
        if (!SCHEDULED.equals(lesson.status())) {
            throw conflict("LESSON_STATUS_CHANGED", "当前课程状态不允许确认",
                    Map.of("status", lesson.status()));
        }
        if (request.expectedVersion() != lesson.version()) {
            throw conflict("LESSON_VERSION_CONFLICT", "课程版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedVersion(), "actualVersion", lesson.version()));
        }

        List<UUID> attendeeIds = request.actualAttendeeStudentIds() == null
                ? List.of() : request.actualAttendeeStudentIds().stream().distinct().toList();
        List<UUID> plannedParticipantIds = queryRepository.findParticipantIds(lessonId);
        if (!new HashSet<>(plannedParticipantIds).containsAll(attendeeIds)) {
            throw badRequest("ATTENDEE_NOT_IN_LESSON", "实际到课学生必须来自计划学生名单");
        }
        validateConfirmationFacts(lesson.lessonType(), request, attendeeIds);

        OffsetDateTime accountingAt = request.actualStartAt() == null
                ? lesson.plannedStartAt() : request.actualStartAt();
        LocalDate accountingDate = accountingAt.atZoneSameInstant(ZoneId.of(workspace.timezone())).toLocalDate();
        YearMonth salaryMonth = YearMonth.from(accountingDate);
        RuleSnapshot ruleSnapshot = requireEffectiveRule(workspaceId, accountingDate);
        int obligationUsedBefore = obligationUsedBeforeOverride == null
                ? obligationUsedBefore(workspaceId, salaryMonth, accountingAt, lessonId)
                : obligationUsedBeforeOverride;
        LessonCompensationResult result = calculator.calculateLesson(
                new LessonFact(lesson.lessonType(), request.outcomeCode(), lesson.plannedDurationMinutes(),
                        request.actualDurationMinutes(), plannedParticipantIds.size(), attendeeIds.size(),
                        request.teacherConfirmedHeadcount()), ruleSnapshot.rule(), obligationUsedBefore);
        if (hasLaterConfirmedLesson(workspaceId, salaryMonth, accountingAt, lessonId)) {
            throw conflict("LATE_CONFIRMATION_REQUIRES_ADJUSTMENT",
                    "该自然月已有更晚发生的已确认课程，当前版本暂不允许直接插入以免覆盖历史计算",
                    Map.of("lessonId", lessonId, "salaryMonth", salaryMonth.toString()));
        }
        return new PreparedConfirmation(lesson, plannedParticipantIds, attendeeIds, accountingAt, salaryMonth, ruleSnapshot, result);
    }

    @Transactional(readOnly = true)
    public SalaryMonthResponse getSalaryMonth(UUID workspaceId, YearMonth month) {
        requireWorkspace(workspaceId);
        MonthSummary summary = loadMonthSummary(workspaceId, month);
        List<SalaryMonthLessonDetail> details = queryRepository.findWorkHourIds(workspaceId, month).stream()
                .map(queryRepository::loadSalaryMonthDetail)
                .toList();
        return new SalaryMonthResponse(summary, details);
    }

    @Transactional
    public SalaryMonthResponse confirmBaseSalary(
            UUID workspaceId, YearMonth month, ConfirmBaseSalaryRequest request) {
        requireWorkspace(workspaceId);
        if (queryRepository.findSalaryMonth(workspaceId, month).isEmpty()) {
            RuleSnapshot ruleSnapshot = requireEffectiveRule(workspaceId, month.atDay(1));
            refreshSalaryMonth(workspaceId, month, ruleSnapshot.rule());
        }
        SalaryMonthRow salaryMonth = queryRepository.findSalaryMonth(workspaceId, month).orElseThrow();
        if (!"PENDING_CONFIRMATION".equals(salaryMonth.status())) {
            throw conflict("BASE_SALARY_STATUS_CHANGED", "当前底薪状态不允许确认",
                    Map.of("status", salaryMonth.status()));
        }
        if (request.expectedVersion() != salaryMonth.version()) {
            throw conflict("SALARY_MONTH_VERSION_CONFLICT", "月度薪资版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedVersion(), "actualVersion", salaryMonth.version()));
        }

        long candidateSalary = salaryMonth.baseSalaryCandidateFen() == null
                ? 0 : salaryMonth.baseSalaryCandidateFen();
        String note = normalizedOptional(request.note());
        if (request.confirmedBaseSalaryFen() != candidateSalary && note == null) {
            throw badRequest("BASE_SALARY_ADJUSTMENT_REASON_REQUIRED", "确认金额与候选底薪不一致时必须填写调整原因");
        }
        int updated = commandRepository.confirmBaseSalary(
                salaryMonth.id(), workspaceId, request.confirmedBaseSalaryFen(), request.expectedVersion());
        if (updated == 0) {
            throw conflict("SALARY_MONTH_VERSION_CONFLICT", "月度薪资版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedVersion()));
        }
        commandRepository.insertBaseSalaryAdjustment(
                workspaceId, salaryMonth.id(),
                note == null ? "按系统候选底薪确认" : note,
                request.confirmedBaseSalaryFen() - candidateSalary);
        return getSalaryMonth(workspaceId, month);
    }

    @Transactional
    public SalaryMonthResponse adjustPerformancePay(
            UUID workspaceId, YearMonth month, AdjustPerformancePayRequest request) {
        requireWorkspace(workspaceId);
        SalaryMonthRow salaryMonth = queryRepository.findSalaryMonth(workspaceId, month)
                .orElseThrow(() -> notFound("SALARY_MONTH_NOT_FOUND", "该月薪资汇总不存在", Map.of("month", month.toString())));
        if (request.expectedSalaryMonthVersion() != salaryMonth.version()) {
            throw conflict("SALARY_MONTH_VERSION_CONFLICT", "月度薪资版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedSalaryMonthVersion(), "actualVersion", salaryMonth.version()));
        }
        var target = queryRepository.findPerformancePayTarget(workspaceId, request.performancePayId())
                .orElseThrow(() -> notFound("PERFORMANCE_PAY_NOT_FOUND", "绩效课酬记录不存在", Map.of("performancePayId", request.performancePayId())));
        if (!month.atDay(1).equals(target.salaryMonth())) {
            throw badRequest("PERFORMANCE_PAY_MONTH_MISMATCH", "课酬记录不属于当前自然月");
        }
        if (!"CALCULATED".equals(target.calculationStatus()) || target.amountFen() == null) {
            throw conflict("PERFORMANCE_PAY_NOT_ADJUSTABLE", "当前课酬状态不允许人工调整", Map.of("status", target.calculationStatus()));
        }
        long delta = request.adjustedAmountFen() - target.amountFen();
        commandRepository.insertPerformancePayAdjustment(workspaceId, request.performancePayId(), request.reason().trim(), delta);
        refreshSalaryMonth(workspaceId, month, requireEffectiveRule(workspaceId, month.atDay(1)).rule());
        return getSalaryMonth(workspaceId, month);
    }

    @Transactional
    public SalaryMonthResponse adjustWorkHour(
            UUID workspaceId, YearMonth month, AdjustWorkHourRequest request) {
        requireWorkspace(workspaceId);
        SalaryMonthRow salaryMonth = queryRepository.findSalaryMonth(workspaceId, month)
                .orElseThrow(() -> notFound("SALARY_MONTH_NOT_FOUND", "该月薪资汇总不存在", Map.of("month", month.toString())));
        if (request.expectedSalaryMonthVersion() != salaryMonth.version()) {
            throw conflict("SALARY_MONTH_VERSION_CONFLICT", "月度薪资版本已变化，请刷新后重试",
                    Map.of("expectedVersion", request.expectedSalaryMonthVersion(), "actualVersion", salaryMonth.version()));
        }
        List<RecalculationInput> inputs = queryRepository.findRecalculationInputs(workspaceId, month);
        RecalculationInput target = inputs.stream().filter(item -> item.workHourId().equals(request.workHourRecordId()))
                .findFirst().orElseThrow(() -> notFound("WORK_HOUR_NOT_FOUND", "课时记录不存在或不属于当前自然月",
                        Map.of("workHourRecordId", request.workHourRecordId())));
        int currentMinutes = target.originalCountedMinutes()
                + queryRepository.sumWorkHourMinuteAdjustments(workspaceId, target.workHourId());
        int delta = request.adjustedCountedMinutes() - currentMinutes;
        if (delta == 0) {
            throw badRequest("WORK_HOUR_ADJUSTMENT_NO_CHANGE", "调整后的有效课时与当前值相同");
        }
        commandRepository.insertWorkHourAdjustment(workspaceId, target.lessonId(), target.workHourId(), request.reason().trim(), delta);

        int obligationUsed = 0;
        for (RecalculationInput input : inputs) {
            int countedMinutes = input.originalCountedMinutes()
                    + queryRepository.sumWorkHourMinuteAdjustments(workspaceId, input.workHourId());
            if (countedMinutes < 0) {
                throw badRequest("WORK_HOUR_ADJUSTMENT_NEGATIVE", "调整后有效课时不能小于零");
            }
            RuleSnapshot ruleSnapshot = queryRepository.findRuleSnapshot(input.ruleVersionId());
            LessonFact fact = new LessonFact(input.lessonType(), input.outcome(), 0,
                    input.actualDurationMinutes(), input.plannedHeadcount(), input.actualAttendanceHeadcount(),
                    input.teacherConfirmedHeadcount());
            LessonCompensationResult result = calculator.calculateLessonWithCountedMinutes(
                    fact, ruleSnapshot.rule(), obligationUsed, countedMinutes);
            if (result.compensationBlocked()) {
                throw conflict("WORK_HOUR_RECALCULATION_BLOCKED", "该月存在无法自动重算的课时记录",
                        Map.of("lessonId", input.lessonId(), "reason", result.blockReason().name()));
            }
            Long payFen = result.performanceMinutes() == 0 ? null : result.performancePayFen();
            commandRepository.upsertWorkHourRecalculation(workspaceId, input.workHourId(), countedMinutes,
                    result.obligationMinutes(), result.performanceMinutes(), payFen);
            obligationUsed += result.obligationMinutes();
        }
        refreshSalaryMonth(workspaceId, month, requireEffectiveRule(workspaceId, month.atDay(1)).rule());
        return getSalaryMonth(workspaceId, month);
    }

    @Transactional(readOnly = true)
    public DashboardResponse getDashboard(UUID workspaceId, LocalDate date) {
        WorkspaceView workspace = requireWorkspace(workspaceId);
        ZoneId zone = ZoneId.of(workspace.timezone());
        OffsetDateTime from = date.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime to = date.plusDays(1).atStartOfDay(zone).toOffsetDateTime();
        List<LessonView> lessons = listLessons(workspaceId, from, to);
        Instant now = Instant.now();
        int scheduled = 0;
        int confirmed = 0;
        int cancelled = 0;
        int pending = 0;
        for (LessonView lesson : lessons) {
            if (SCHEDULED.equals(lesson.status())) {
                scheduled++;
                if (lesson.plannedStartAt().plusMinutes(lesson.plannedDurationMinutes()).toInstant().isBefore(now)) {
                    pending++;
                }
            } else if (CONFIRMED.equals(lesson.status())) {
                confirmed++;
            } else if (CANCELLED.equals(lesson.status())) {
                cancelled++;
            }
        }
        TodayAggregate aggregate = queryRepository.loadTodayAggregate(workspaceId, from, to);
        TodaySummary today = new TodaySummary(
                lessons.size(), aggregate.confirmedLessons(), aggregate.actualMinutes(),
                aggregate.attendanceCount(), aggregate.performancePayFen());
        return new DashboardResponse(date, workspace.timezone(), lessons,
                new DashboardCounts(scheduled, confirmed, cancelled, pending), today,
                loadMonthSummary(workspaceId, YearMonth.from(date)));
    }

    private void insertRule(TeacherWorkspaceEntity workspace, CompensationRuleRequest request) {
        insertRule(buildRule(workspace.getId(), 1, request));
    }

    private void insertRule(CompensationRuleVersionEntity rule) {
        ruleRepository.insert(rule);
        rule.getGroupRateBands().forEach(band -> commandRepository.insertGroupRateBand(
                new GroupRateBandInsert(band.getId(), rule.getId(), band.getMinHeadcount(),
                        band.getMaxHeadcount(), band.getHourlyRateFen())));
        rule.getOutcomePolicies().forEach(policy -> commandRepository.insertOutcomePolicy(
                new OutcomePolicyInsert(policy.getId(), rule.getId(), policy.getOutcomeCode(),
                        policy.isCountsTowardObligation(), policy.isEligibleForPerformance())));
    }

    private CompensationRuleVersionEntity buildRule(
            UUID workspaceId,
            int versionNumber,
            CompensationRuleRequest request) {
        CompensationRuleVersionEntity rule = new CompensationRuleVersionEntity(
                UUID.randomUUID(), workspaceId, versionNumber, request.effectiveFrom(), ACTIVE,
                request.monthlyBaseSalaryFen(), request.monthlyObligationMinutes(),
                request.bottomSalaryStrategy(), request.shortfallDeductionPerHourFen(),
                request.durationBasis(), request.thresholdStrategy(), request.headcountBasis(),
                request.oneToOneHourlyRateFen());
        if (request.groupRateBands() != null) {
            for (var band : request.groupRateBands()) {
                rule.addRateBand(UUID.randomUUID(), band.minHeadcount(),
                        band.maxHeadcount(), band.hourlyRateFen());
            }
        }
        if (request.outcomePolicies() != null) {
            for (var policy : request.outcomePolicies()) {
                rule.addOutcomePolicy(UUID.randomUUID(), policy.outcomeCode(),
                        policy.countsTowardObligation(), policy.eligibleForPerformance());
            }
        }
        return rule;
    }

    private void validateInitialRule(CompensationRuleRequest request) {
        validateRule(request, true);
    }

    private void validateRule(CompensationRuleRequest request, boolean initial) {
        if (request.effectiveFrom().getDayOfMonth() != 1) {
            throw badRequest("RULE_EFFECTIVE_DATE_INVALID",
                    initial ? "初始底薪规则必须从自然月首日生效" : "薪资规则必须从自然月首日生效");
        }
        List<RateBand> bands = request.groupRateBands() == null ? List.of()
                : request.groupRateBands().stream()
                .map(band -> new RateBand(band.minHeadcount(), band.maxHeadcount(), band.hourlyRateFen()))
                .sorted(Comparator.comparingInt(RateBand::minHeadcount)).toList();
        for (int index = 1; index < bands.size(); index++) {
            if (bands.get(index - 1).overlaps(bands.get(index))) {
                throw badRequest("GROUP_RATE_BANDS_OVERLAP", "班课人数费率档位不能重叠");
            }
        }
        if (request.bottomSalaryStrategy().name().equals("DEDUCT_BY_SHORTFALL_HOUR")
                && request.shortfallDeductionPerHourFen() == 0) {
            throw badRequest("SHORTFALL_DEDUCTION_REQUIRED", "按缺口扣减时必须配置每小时扣减金额");
        }
        if (request.outcomePolicies() != null) {
            Set<LessonOutcome> outcomes = new HashSet<>();
            for (var policy : request.outcomePolicies()) {
                if (policy.outcomeCode() == LessonOutcome.COMPLETED || !outcomes.add(policy.outcomeCode())) {
                    throw badRequest("OUTCOME_POLICY_INVALID", "异常结果策略重复或包含正常完成结果");
                }
            }
        }
    }

    private void ensureUniqueSubjectNames(BootstrapRequest request) {
        Set<String> names = new HashSet<>();
        for (var subject : request.subjects()) {
            if (!names.add(normalizedRequired(subject.name()).toLowerCase(java.util.Locale.ROOT))) {
                throw badRequest("SUBJECT_NAME_DUPLICATED", "科目名称不能重复");
            }
        }
    }

    private void ensureSubjectNameAvailable(UUID workspaceId, String name, UUID excludedId) {
        long duplicated = excludedId == null
                ? subjectRepository.countByWorkspaceAndName(workspaceId, name)
                : subjectRepository.countByWorkspaceAndNameExcludingId(workspaceId, name, excludedId);
        if (duplicated > 0) {
            throw conflict("SUBJECT_NAME_DUPLICATED", "科目名称不能重复", Map.of("name", name));
        }
    }

    private void ensureLessonGroupNameAvailable(UUID workspaceId, String name, UUID excludedId) {
        long duplicated = excludedId == null
                ? lessonGroupRepository.countByWorkspaceAndName(workspaceId, name)
                : lessonGroupRepository.countByWorkspaceAndNameExcludingId(workspaceId, name, excludedId);
        if (duplicated > 0) {
            throw conflict("LESSON_GROUP_NAME_DUPLICATED", "常用班组名称不能重复", Map.of("name", name));
        }
    }

    private List<UUID> normalizedGroupStudentIds(List<UUID> studentIds) {
        if (studentIds == null) {
            throw badRequest("LESSON_GROUP_MEMBERS_INVALID", "常用班组至少需要两名学生");
        }
        List<UUID> normalized = studentIds.stream().distinct().toList();
        if (normalized.size() < 2) {
            throw badRequest("LESSON_GROUP_MEMBERS_INVALID", "常用班组至少需要两名学生");
        }
        return normalized;
    }

    private LessonGroupView requireLessonGroupView(UUID workspaceId, UUID groupId) {
        return queryRepository.findLessonGroups(workspaceId).stream()
                .filter(group -> group.id().equals(groupId))
                .findFirst()
                .orElseThrow(() -> notFound("LESSON_GROUP_NOT_FOUND", "常用班组不存在", Map.of("groupId", groupId)));
    }

    private StudentView toStudentView(StudentEntity student) {
        return new StudentView(student.getId(), student.getDisplayName(),
                student.getGrade(), student.getDisambiguationNote(), student.getStatus());
    }

    private SubjectView toSubjectView(SubjectEntity subject) {
        return new SubjectView(subject.getId(), subject.getName(), subject.getStatus());
    }

    private String normalizedRequired(String value) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            throw badRequest("CATALOG_NAME_REQUIRED", "名称不能为空");
        }
        return normalized;
    }

    private String normalizedOptional(String value) {
        if (value == null) {
            return null;
        }
        String normalized = value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private WorkspaceView requireWorkspace(UUID workspaceId) {
        TeacherWorkspaceEntity workspace = requireWorkspaceEntity(workspaceId);
        return new WorkspaceView(workspace.getId(), workspace.getTeacherExternalId(),
                workspace.getTimezone(), workspace.getWeekStartsOn());
    }

    private TeacherWorkspaceEntity requireWorkspaceEntity(UUID workspaceId) {
        TeacherWorkspaceEntity workspace = workspaceRepository.selectById(workspaceId);
        if (workspace == null) {
            throw notFound("WORKSPACE_NOT_FOUND", "教师工作区不存在", Map.of("workspaceId", workspaceId));
        }
        return workspace;
    }

    private SubjectEntity requireActiveSubject(UUID workspaceId, UUID subjectId) {
        SubjectEntity subject = subjectRepository.findByIdAndWorkspaceIdAndStatus(subjectId, workspaceId, ACTIVE);
        if (subject == null) {
            throw badRequest("SUBJECT_NOT_ACTIVE", "科目不存在或已停用");
        }
        return subject;
    }

    private List<StudentEntity> requireActiveStudents(UUID workspaceId, List<UUID> participantIds) {
        if (participantIds.isEmpty()) {
            throw badRequest("LESSON_PARTICIPANTS_REQUIRED", "课程必须选择学生");
        }
        List<StudentEntity> students = studentRepository.findAllActiveByIds(
                workspaceId, ACTIVE, participantIds);
        if (students.size() != participantIds.size()) {
            throw badRequest("STUDENT_NOT_ACTIVE", "学生不存在、已归档或不属于当前工作区");
        }
        return students;
    }

    private void validateParticipantCount(LessonType type, List<UUID> participants) {
        if (type == LessonType.ONE_TO_ONE && participants.size() != 1) {
            throw badRequest("ONE_TO_ONE_PARTICIPANT_INVALID", "1 对 1 课程必须且只能选择一名学生");
        }
        if (type == LessonType.GROUP && participants.size() < 2) {
            throw badRequest("GROUP_PARTICIPANTS_INVALID", "班课至少需要两名学生");
        }
    }

    private static final java.util.regex.Pattern GRADE_PREFIX_PATTERN =
            java.util.regex.Pattern.compile("^(小学[一二三四五六]年级|初[一二三]|高[一二三])");

    private String extractGradePrefix(String subjectName) {
        if (subjectName == null || subjectName.isBlank()) {
            return null;
        }
        var matcher = GRADE_PREFIX_PATTERN.matcher(subjectName.trim());
        return matcher.find() ? matcher.group(1) : null;
    }

    private void validateGroupGrades(List<StudentEntity> students, String contextLabel) {
        java.util.LinkedHashSet<String> grades = new java.util.LinkedHashSet<>();
        boolean hasUnassigned = false;
        for (StudentEntity student : students) {
            String grade = normalizedOptional(student.getGrade());
            if (grade == null) {
                hasUnassigned = true;
            } else {
                grades.add(grade);
            }
        }
        if (grades.size() > 1) {
            throw badRequest("GROUP_GRADE_MISMATCH",
                    contextLabel + "不支持跨年级合班（当前包含：" + String.join("、", grades) + "），请选择同年级学生");
        }
        if (grades.size() == 1 && hasUnassigned) {
            throw badRequest("GROUP_GRADE_MISMATCH",
                    contextLabel + "仅限同年级学生一起上课，请先为未设置年级的学生补充年级");
        }
    }

    private void validateSubjectGradeConsistency(SubjectEntity subject, List<StudentEntity> students) {
        String subjectGrade = extractGradePrefix(subject.getName());
        if (subjectGrade == null) {
            return;
        }
        for (StudentEntity student : students) {
            String studentGrade = normalizedOptional(student.getGrade());
            if (studentGrade != null && !subjectGrade.equals(studentGrade)) {
                throw badRequest("SUBJECT_GRADE_MISMATCH",
                        "科目「" + subject.getName() + "」与学生" + student.getDisplayName() + "的年级（" + studentGrade + "）不一致");
            }
        }
    }

    private void validateLessonGradeRules(LessonType type, SubjectEntity subject, List<StudentEntity> students) {
        if (type == LessonType.GROUP) {
            validateGroupGrades(students, "班课");
        }
        validateSubjectGradeConsistency(subject, students);
    }

    private void validateRecurringRequest(UUID workspaceId, RecurringScheduleRequest request) {
        SubjectEntity subject = requireActiveSubject(workspaceId, request.subjectId());
        List<UUID> participants = request.participantIds().stream().distinct().toList();
        validateParticipantCount(request.lessonType(), participants);
        List<StudentEntity> students = requireActiveStudents(workspaceId, participants);
        validateLessonGradeRules(request.lessonType(), subject, students);
        if (request.effectiveUntil().isBefore(request.effectiveFrom())) {
            throw badRequest("RECURRING_DATE_RANGE_INVALID", "周期排课结束日期不能早于开始日期");
        }
        if (request.effectiveFrom().plusYears(1).isBefore(request.effectiveUntil())) {
            throw badRequest("RECURRING_DATE_RANGE_TOO_LONG", "单次周期排课最长支持一年");
        }
        List<Integer> weekdays = normalizedWeekdays(request.weekdays());
        if (weekdays.isEmpty()) {
            throw badRequest("RECURRING_WEEKDAY_REQUIRED", "周期排课至少选择一个星期");
        }
    }

    private List<OffsetDateTime> recurringStarts(RecurringScheduleRequest request, ZoneId zone) {
        Set<Integer> weekdays = new HashSet<>(normalizedWeekdays(request.weekdays()));
        List<OffsetDateTime> starts = new ArrayList<>();
        LocalDate cursor = request.effectiveFrom();
        while (!cursor.isAfter(request.effectiveUntil())) {
            if (weekdays.contains(cursor.getDayOfWeek().getValue())) {
                starts.add(LocalDateTime.of(cursor, request.plannedStartTime()).atZone(zone).toOffsetDateTime());
                if (starts.size() > 366) {
                    throw badRequest("RECURRING_OCCURRENCES_TOO_MANY", "一次最多生成 366 节周期课程");
                }
            }
            cursor = cursor.plusDays(1);
        }
        if (starts.isEmpty()) {
            throw badRequest("RECURRING_OCCURRENCE_EMPTY", "当前日期范围内没有匹配的上课日期");
        }
        return starts;
    }

    private List<Integer> normalizedWeekdays(List<Integer> weekdays) {
        return weekdays.stream().distinct().sorted().toList();
    }

    private String recurrenceRule(List<Integer> weekdays) {
        return "FREQ=WEEKLY;BYDAY=" + weekdays.stream()
                .map(day -> switch (day) {
                    case 1 -> "MO";
                    case 2 -> "TU";
                    case 3 -> "WE";
                    case 4 -> "TH";
                    case 5 -> "FR";
                    case 6 -> "SA";
                    case 7 -> "SU";
                    default -> throw new IllegalArgumentException("weekday out of range");
                })
                .collect(java.util.stream.Collectors.joining(","));
    }

    private void checkScheduleConflict(UUID workspaceId, OffsetDateTime startAt, OffsetDateTime endAt) {
        checkScheduleConflict(workspaceId, startAt, endAt, null);
    }

    private ValidatedLessonDraft validateLessonDraft(UUID workspaceId, CreateLessonRequest request) {
        SubjectEntity subject = requireActiveSubject(workspaceId, request.subjectId());
        List<UUID> participants = request.participantIds().stream().distinct().toList();
        validateParticipantCount(request.lessonType(), participants);
        List<StudentEntity> activeStudents = requireActiveStudents(workspaceId, participants);
        validateLessonGradeRules(request.lessonType(), subject, activeStudents);
        checkScheduleConflict(workspaceId, request.plannedStartAt(),
                request.plannedStartAt().plusMinutes(request.plannedDurationMinutes()));
        return new ValidatedLessonDraft(subject, activeStudents);
    }

    private void checkScheduleConflict(
            UUID workspaceId,
            OffsetDateTime startAt,
            OffsetDateTime endAt,
            UUID excludedLessonId) {
        List<LessonTimeRange> ranges = excludedLessonId == null
                ? queryRepository.findScheduleRanges(workspaceId, CANCELLED)
                : queryRepository.findScheduleRanges(workspaceId, CANCELLED, excludedLessonId);
        for (LessonTimeRange range : ranges) {
            OffsetDateTime existingEnd = range.startAt().plusMinutes(range.durationMinutes());
            if (startAt.isBefore(existingEnd) && range.startAt().isBefore(endAt)) {
                throw conflict("LESSON_TIME_CONFLICT", "课程时间与已有课程冲突",
                        Map.of("conflictingLessonId", range.id()));
            }
        }
    }

    private LessonRow requireLessonRow(UUID workspaceId, UUID lessonId) {
        return queryRepository.findLessonRow(workspaceId, lessonId)
                .orElseThrow(() -> notFound("LESSON_NOT_FOUND", "课程不存在", Map.of("lessonId", lessonId)));
    }

    private LessonRow requireEditableLesson(UUID workspaceId, UUID lessonId, long expectedVersion) {
        LessonRow lesson = requireLessonRow(workspaceId, lessonId);
        if (!SCHEDULED.equals(lesson.status())) {
            throw conflict("LESSON_NOT_EDITABLE", "只有待确认课程可以修改或取消",
                    Map.of("status", lesson.status()));
        }
        if (lesson.version() != expectedVersion) {
            throw conflict("LESSON_VERSION_CONFLICT", "课程版本已变化，请刷新后重试",
                    Map.of("expectedVersion", expectedVersion, "actualVersion", lesson.version()));
        }
        return lesson;
    }

    private void validateConfirmationFacts(
            LessonType lessonType,
            ConfirmLessonRequest request,
            List<UUID> attendeeIds) {
        if (request.outcomeCode() == LessonOutcome.COMPLETED && request.actualDurationMinutes() <= 0) {
            throw badRequest("ACTUAL_DURATION_REQUIRED", "正常完成课程必须填写实际授课分钟");
        }
        if (request.outcomeCode() == LessonOutcome.COMPLETED && attendeeIds.isEmpty()) {
            throw badRequest("ACTUAL_ATTENDEE_REQUIRED", "正常完成课程必须选择实际到课学生");
        }
        if (lessonType == LessonType.ONE_TO_ONE && attendeeIds.size() > 1) {
            throw badRequest("ONE_TO_ONE_ATTENDANCE_INVALID", "1 对 1 课程最多一名学生到课");
        }
    }

    private int obligationUsedBefore(
            UUID workspaceId,
            YearMonth month,
            OffsetDateTime accountingAt,
            UUID lessonId) {
        List<OrderedWorkHour> records = queryRepository.findOrderedWorkHours(workspaceId, month);
        return records.stream()
                .filter(record -> record.accountingAt().isBefore(accountingAt)
                        || (record.accountingAt().isEqual(accountingAt)
                        && record.lessonId().toString().compareTo(lessonId.toString()) < 0))
                .mapToInt(OrderedWorkHour::obligationMinutes)
                .sum();
    }

    private boolean hasLaterConfirmedLesson(
            UUID workspaceId,
            YearMonth month,
            OffsetDateTime accountingAt,
            UUID lessonId) {
        List<OrderedWorkHour> records = queryRepository.findOrderedWorkHours(workspaceId, month);
        return records.stream().anyMatch(record -> record.accountingAt().isAfter(accountingAt)
                || (record.accountingAt().isEqual(accountingAt)
                && record.lessonId().toString().compareTo(lessonId.toString()) > 0));
    }

    private RuleSnapshot requireEffectiveRule(UUID workspaceId, LocalDate date) {
        List<RuleSnapshot> rules = queryRepository.findEffectiveRules(workspaceId, date);
        if (rules.isEmpty()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "COMPENSATION_RULE_NOT_FOUND",
                    "该日期尚未建立有效的薪资规则", Map.of("date", date));
        }
        if (rules.size() > 1) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "COMPENSATION_RULE_NOT_UNIQUE",
                    "课程发生日期没有唯一有效的薪资规则", Map.of("date", date));
        }
        return rules.getFirst();
    }

    private Long resolveHourlyRate(
            CompensationRule rule,
            LessonType lessonType,
            int billableHeadcount,
            int performanceMinutes,
            boolean blocked) {
        if (performanceMinutes == 0 || blocked) {
            return null;
        }
        if (lessonType == LessonType.ONE_TO_ONE) {
            return rule.oneToOneHourlyRateFen();
        }
        return rule.groupRateBands().stream()
                .filter(band -> band.contains(billableHeadcount))
                .map(RateBand::hourlyRateFen)
                .findFirst().orElse(null);
    }

    private void refreshSalaryMonth(UUID workspaceId, YearMonth month, CompensationRule rule) {
        MonthAggregate aggregate = queryRepository.loadMonthAggregate(workspaceId, month);
        BaseSalaryCandidate candidate = calculator.calculateBaseSalaryCandidate(
                rule, aggregate.confirmedEffectiveMinutes());
        var existingSalaryMonth = queryRepository.findSalaryMonth(workspaceId, month);
        boolean requiresReconfirmation = existingSalaryMonth
                .map(row -> queryRepository.hasBaseSalaryAdjustment(workspaceId, row.id())
                        || queryRepository.hasPerformancePayAdjustment(workspaceId, month))
                .orElse(false);
        boolean automaticallyConfirmed = !candidate.requiresManualConfirmation() && !requiresReconfirmation;
        String status = automaticallyConfirmed ? CONFIRMED : "PENDING_CONFIRMATION";
        Long confirmedSalary = automaticallyConfirmed ? candidate.amountFen() : null;
        var salaryMonthId = queryRepository.findSalaryMonthId(workspaceId, month);
        if (salaryMonthId.isEmpty()) {
            commandRepository.insertSalaryMonth(UUID.randomUUID(), workspaceId, month,
                    rule.monthlyBaseSalaryFen(), candidate.amountFen(), confirmedSalary,
                    rule.monthlyObligationMinutes(), status);
        } else {
            commandRepository.updateSalaryMonth(salaryMonthId.get(), rule.monthlyBaseSalaryFen(),
                    candidate.amountFen(), confirmedSalary, rule.monthlyObligationMinutes(), status);
        }
    }

    private MonthSummary loadMonthSummary(UUID workspaceId, YearMonth month) {
        MonthAggregate aggregate = queryRepository.loadMonthAggregate(workspaceId, month);
        var salaryMonth = queryRepository.findSalaryMonth(workspaceId, month);
        if (salaryMonth.isEmpty()) {
            RuleSnapshot ruleSnapshot = requireEffectiveRule(workspaceId, month.atDay(1));
            BaseSalaryCandidate candidate = calculator.calculateBaseSalaryCandidate(
                    ruleSnapshot.rule(), aggregate.confirmedEffectiveMinutes());
            boolean confirmed = !candidate.requiresManualConfirmation();
            Long confirmedSalary = confirmed ? candidate.amountFen() : null;
            return monthSummary(month, ruleSnapshot.rule().monthlyBaseSalaryFen(), candidate.amountFen(),
                    confirmedSalary, confirmed ? CONFIRMED : "PENDING_CONFIRMATION",
                    ruleSnapshot.rule().monthlyObligationMinutes(), aggregate, 0);
        }
        SalaryMonthRow row = salaryMonth.get();
        return monthSummary(month, row.configuredBaseSalaryFen(),
                row.baseSalaryCandidateFen() == null ? 0 : row.baseSalaryCandidateFen(),
                row.confirmedBaseSalaryFen(), row.status(), row.obligationTargetMinutes(), aggregate, row.version());
    }

    private MonthSummary monthSummary(
            YearMonth month,
            long configuredSalary,
            long candidateSalary,
            Long confirmedSalary,
            String status,
            int obligationTarget,
            MonthAggregate aggregate,
            long version) {
        int remaining = Math.max(0, obligationTarget - aggregate.obligationMinutes());
        Long total = confirmedSalary == null ? null : confirmedSalary + aggregate.performancePayFen();
        return new MonthSummary(month, configuredSalary, candidateSalary, confirmedSalary, status,
                obligationTarget, aggregate.confirmedEffectiveMinutes(), aggregate.obligationMinutes(),
                remaining, aggregate.performanceMinutes(), aggregate.performancePayFen(), total, version);
    }

    private LessonView requireLessonView(UUID lessonId) {
        return queryRepository.findLesson(lessonId)
                .orElseThrow(() -> notFound("LESSON_NOT_FOUND", "课程不存在", Map.of("lessonId", lessonId)));
    }

    private ConfirmationResponse loadConfirmationResponse(UUID confirmationId) {
        ConfirmationDetails details = queryRepository.loadConfirmationDetails(confirmationId);
        return new ConfirmationResponse(details.lesson(), details.confirmation(), details.workHour(), details.pay(),
                loadMonthSummary(details.workspaceId(), details.workHour().salaryMonth()));
    }

    private CompensationRuleView loadLatestRuleView(UUID workspaceId) {
        return queryRepository.findLatestRuleView(workspaceId)
                .orElseThrow(() -> notFound("COMPENSATION_RULE_NOT_FOUND", "薪资规则不存在",
                        Map.of("workspaceId", workspaceId)));
    }

    private void validateIdempotencyKey(String key) {
        if (key == null || key.isBlank() || key.length() > 120) {
            throw badRequest("IDEMPOTENCY_KEY_INVALID", "Idempotency-Key 必填且最长 120 个字符");
        }
    }

    private String batchLessonIdempotencyKey(String batchIdempotencyKey, UUID lessonId) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((batchIdempotencyKey + ":" + lessonId).getBytes(StandardCharsets.UTF_8));
            return "batch-" + HexFormat.of().formatHex(hash);
        } catch (java.security.NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 算法不可用", exception);
        }
    }

    private ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }

    private ApiException conflict(String code, String message, Map<String, Object> details) {
        return new ApiException(HttpStatus.CONFLICT, code, message, details);
    }

    private record ValidatedLessonDraft(SubjectEntity subject, List<StudentEntity> activeStudents) {
    }

    private record PreparedConfirmation(
            LessonRow lesson,
            List<UUID> plannedParticipantIds,
            List<UUID> attendeeIds,
            OffsetDateTime accountingAt,
            YearMonth salaryMonth,
            RuleSnapshot ruleSnapshot,
            LessonCompensationResult result) {
    }

    private ApiException notFound(String code, String message, Map<String, Object> details) {
        return new ApiException(HttpStatus.NOT_FOUND, code, message, details);
    }

}
