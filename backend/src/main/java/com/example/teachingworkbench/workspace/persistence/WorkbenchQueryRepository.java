package com.example.teachingworkbench.workspace.persistence;

import com.example.teachingworkbench.compensation.domain.CompensationRule;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.compensation.domain.OutcomePolicy;
import com.example.teachingworkbench.compensation.domain.RateBand;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CompensationRuleView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.PerformancePayView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SalaryMonthLessonDetail;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentRef;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonGroupView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectRef;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.WorkHourRecordView;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Repository
public class WorkbenchQueryRepository {
    private final WorkbenchReadMapper mapper;

    public WorkbenchQueryRepository(WorkbenchReadMapper mapper) {
        this.mapper = mapper;
    }

    public List<StudentView> findStudents(UUID workspaceId) {
        return mapper.findStudents(workspaceId);
    }

    public List<LessonGroupView> findLessonGroups(UUID workspaceId) {
        java.util.LinkedHashMap<UUID, LessonGroupAccumulator> groups = new java.util.LinkedHashMap<>();
        mapper.findLessonGroups(workspaceId).forEach(row -> {
            LessonGroupAccumulator group = groups.computeIfAbsent(row.groupId(), id -> new LessonGroupAccumulator(id, row.groupName(), row.groupStatus()));
            if (row.studentId() != null) {
                group.students.add(new StudentView(row.studentId(), row.displayName(), row.grade(), row.disambiguationNote(), row.studentStatus()));
            }
        });
        return groups.values().stream().map(LessonGroupAccumulator::toView).toList();
    }

    public List<SubjectView> findSubjects(UUID workspaceId) {
        return mapper.findSubjects(workspaceId);
    }

    public List<UUID> findLessonIds(UUID workspaceId, OffsetDateTime from, OffsetDateTime to) {
        return mapper.findLessonIds(workspaceId, from, to);
    }

    public Optional<ConfirmationIdentity> findConfirmationIdentity(UUID workspaceId, String idempotencyKey) {
        var row = mapper.findConfirmationIdentity(workspaceId, idempotencyKey);
        return row == null ? Optional.empty()
                : Optional.of(new ConfirmationIdentity(row.confirmationId(), row.lessonId()));
    }

    public List<UUID> findWorkHourIds(UUID workspaceId, YearMonth month) {
        return mapper.findWorkHourIds(workspaceId, month.atDay(1));
    }

    public List<LessonTimeRange> findScheduleRanges(UUID workspaceId, String excludedStatus) {
        return findScheduleRanges(workspaceId, excludedStatus, null);
    }

    public List<LessonTimeRange> findScheduleRanges(
            UUID workspaceId, String excludedStatus, UUID excludedLessonId) {
        return mapper.findScheduleRanges(workspaceId, excludedStatus, excludedLessonId).stream()
                .map(row -> new LessonTimeRange(row.id(), row.plannedStartAt(), row.plannedDurationMinutes()))
                .toList();
    }

    public Optional<UUID> findRecurringScheduleId(UUID workspaceId, String idempotencyKey) {
        return Optional.ofNullable(mapper.findRecurringScheduleId(workspaceId, idempotencyKey));
    }

    public List<UUID> findLessonIdsByRecurringSchedule(UUID recurringScheduleId) {
        return mapper.findLessonIdsByRecurringSchedule(recurringScheduleId);
    }

    public Optional<LessonRow> findLessonRow(UUID workspaceId, UUID lessonId) {
        var row = mapper.findLessonRow(workspaceId, lessonId);
        return row == null ? Optional.empty() : Optional.of(new LessonRow(
                row.id(), row.lessonType(), row.plannedStartAt(), row.plannedDurationMinutes(),
                row.status(), row.version()));
    }

    public List<OrderedWorkHour> findOrderedWorkHours(UUID workspaceId, YearMonth month) {
        return mapper.findOrderedWorkHours(workspaceId, month.atDay(1)).stream()
                .map(row -> new OrderedWorkHour(
                        row.lessonId(), row.accountingOccurredAt(), row.obligationMinutes()))
                .toList();
    }

    public List<RecalculationInput> findRecalculationInputs(UUID workspaceId, YearMonth month) {
        return mapper.findRecalculationInputs(workspaceId, month.atDay(1)).stream()
                .map(row -> new RecalculationInput(row.workHourId(), row.lessonId(), row.ruleVersionId(),
                        row.accountingOccurredAt(), row.countedMinutes(), row.outcomeCode(),
                        row.actualDurationMinutes(), row.plannedHeadcount(), row.actualAttendanceHeadcount(),
                        row.teacherConfirmedHeadcount(), row.lessonType()))
                .toList();
    }

    public int sumWorkHourMinuteAdjustments(UUID workspaceId, UUID workHourId) {
        return mapper.sumWorkHourMinuteAdjustments(workspaceId, workHourId);
    }

    public List<RuleSnapshot> findEffectiveRules(UUID workspaceId, LocalDate date) {
        return mapper.findEffectiveRules(workspaceId, date).stream().map(this::toRuleSnapshot).toList();
    }

    public Optional<UUID> findSalaryMonthId(UUID workspaceId, YearMonth month) {
        return Optional.ofNullable(mapper.findSalaryMonthId(workspaceId, month.atDay(1)));
    }

    public Optional<SalaryMonthRow> findSalaryMonth(UUID workspaceId, YearMonth month) {
        var row = mapper.findSalaryMonth(workspaceId, month.atDay(1));
        return row == null ? Optional.empty() : Optional.of(new SalaryMonthRow(
                row.id(), row.configuredBaseSalaryFen(), row.baseSalaryCandidateFen(),
                row.confirmedBaseSalaryFen(), row.obligationTargetMinutes(), row.status(), row.version()));
    }

    public boolean hasBaseSalaryAdjustment(UUID workspaceId, UUID salaryMonthId) {
        return mapper.countBaseSalaryAdjustments(workspaceId, salaryMonthId) > 0;
    }

    public boolean hasPerformancePayAdjustment(UUID workspaceId, YearMonth month) {
        return mapper.countPerformancePayAdjustments(workspaceId, month.atDay(1)) > 0;
    }

    public RuleSnapshot findRuleSnapshot(UUID ruleId) {
        return toRuleSnapshot(mapper.findRule(ruleId));
    }

    public Optional<WorkbenchReadMapper.PerformancePayTargetRow> findPerformancePayTarget(
            UUID workspaceId, UUID performancePayId) {
        return Optional.ofNullable(mapper.findPerformancePayTarget(workspaceId, performancePayId));
    }

    public MonthAggregate loadMonthAggregate(UUID workspaceId, YearMonth month) {
        var row = mapper.loadMonthAggregate(workspaceId, month.atDay(1));
        return new MonthAggregate(row.confirmedEffectiveMinutes(), row.obligationMinutes(),
                row.performanceMinutes(), row.performancePayFen());
    }

    public TodayAggregate loadTodayAggregate(UUID workspaceId, OffsetDateTime from, OffsetDateTime to) {
        var row = mapper.loadTodayAggregate(workspaceId, from, to);
        return new TodayAggregate(row.confirmedLessons(), row.actualMinutes(),
                row.attendanceCount(), row.performancePayFen());
    }

    public Optional<LessonView> findLesson(UUID lessonId) {
        var row = mapper.findLesson(lessonId);
        if (row == null) {
            return Optional.empty();
        }
        return Optional.of(new LessonView(row.id(), row.recurringScheduleId(), new SubjectRef(row.subjectId(), row.subjectName()),
                row.lessonType(), mapper.findParticipants(lessonId), row.plannedStartAt(),
                row.plannedDurationMinutes(), row.status(), row.source(), row.version()));
    }

    public List<StudentRef> findParticipants(UUID lessonId) {
        return mapper.findParticipants(lessonId);
    }

    public List<UUID> findParticipantIds(UUID lessonId) {
        return mapper.findParticipantIds(lessonId);
    }

    public List<UUID> findLessonGroupMemberIds(UUID groupId) {
        return mapper.findLessonGroupMemberIds(groupId);
    }

    public ConfirmationDetails loadConfirmationDetails(UUID confirmationId) {
        var confirmation = mapper.findConfirmation(confirmationId);
        WorkHourRecordView workHour = toWorkHour(mapper.findWorkHourByConfirmation(confirmationId));
        ConfirmationView view = new ConfirmationView(
                confirmation.id(), confirmation.outcomeCode(), confirmation.actualStartAt(),
                confirmation.actualDurationMinutes(), mapper.findConfirmationAttendeeIds(confirmationId),
                confirmation.actualAttendanceHeadcount(), confirmation.teacherConfirmedHeadcount(),
                confirmation.note(), confirmation.createdAt());
        return new ConfirmationDetails(findLesson(confirmation.lessonId()).orElseThrow(), view, workHour,
                mapper.findPayByWorkHour(workHour.id()), mapper.findWorkspaceIdForLesson(confirmation.lessonId()));
    }

    public SalaryMonthLessonDetail loadSalaryMonthDetail(UUID workHourId) {
        return new SalaryMonthLessonDetail(
                findLesson(mapper.findLessonIdForWorkHour(workHourId)).orElseThrow(),
                toWorkHour(mapper.findWorkHourById(workHourId)), mapper.findPayByWorkHour(workHourId));
    }

    public Optional<CompensationRuleView> findLatestRuleView(UUID workspaceId) {
        List<UUID> ids = mapper.findRuleIds(workspaceId);
        return ids.isEmpty() ? Optional.empty() : Optional.of(findRuleView(ids.getFirst()));
    }

    public List<CompensationRuleView> findRuleViews(UUID workspaceId) {
        return mapper.findRuleIds(workspaceId).stream().map(this::findRuleView).toList();
    }

    public Optional<CompensationRuleView> findRuleViewAt(UUID workspaceId, LocalDate date) {
        return Optional.ofNullable(mapper.findRuleIdAt(workspaceId, date)).map(this::findRuleView);
    }

    public boolean hasWorkHoursOnOrAfter(UUID workspaceId, LocalDate effectiveFrom) {
        return mapper.countWorkHoursOnOrAfter(workspaceId, effectiveFrom) > 0;
    }

    private CompensationRuleView findRuleView(UUID ruleId) {
        var row = mapper.findRule(ruleId);
        return new CompensationRuleView(
                row.id(), row.versionNumber(), row.effectiveFrom(), row.effectiveUntil(), row.status(),
                row.monthlyBaseSalaryFen(), row.monthlyObligationMinutes(), row.bottomSalaryStrategy(),
                row.shortfallDeductionPerHourFen(), row.durationBasis(), row.thresholdStrategy(),
                row.headcountBasis(), row.oneToOneHourlyRateFen(), mapper.findRateBandViews(ruleId),
                mapper.findOutcomePolicyViews(ruleId));
    }

    private RuleSnapshot toRuleSnapshot(WorkbenchReadMapper.RuleRow row) {
        List<RateBand> bands = mapper.findRateBandViews(row.id()).stream()
                .map(band -> new RateBand(band.minHeadcount(), band.maxHeadcount(), band.hourlyRateFen()))
                .toList();
        Map<LessonOutcome, OutcomePolicy> policies = new HashMap<>();
        mapper.findOutcomePolicyViews(row.id()).forEach(policy -> policies.put(policy.outcomeCode(),
                new OutcomePolicy(policy.countsTowardObligation(), policy.eligibleForPerformance())));
        CompensationRule rule = new CompensationRule(
                row.monthlyBaseSalaryFen(), row.monthlyObligationMinutes(), row.bottomSalaryStrategy(),
                row.shortfallDeductionPerHourFen(), row.durationBasis(), row.thresholdStrategy(),
                row.headcountBasis(), row.oneToOneHourlyRateFen(), bands, policies);
        return new RuleSnapshot(row.id(), row.versionNumber(), rule);
    }

    private WorkHourRecordView toWorkHour(WorkbenchReadMapper.WorkHourRow row) {
        return new WorkHourRecordView(row.id(), row.accountingOccurredAt(), YearMonth.from(row.salaryMonth()),
                row.plannedMinutes(), row.actualMinutes(), row.countedMinutes(),
                row.obligationMinutes(), row.performanceMinutes(), row.status());
    }

    public record ConfirmationIdentity(UUID confirmationId, UUID lessonId) {}
    private static final class LessonGroupAccumulator {
        private final UUID id;
        private final String name;
        private final String status;
        private final List<StudentView> students = new java.util.ArrayList<>();

        private LessonGroupAccumulator(UUID id, String name, String status) {
            this.id = id;
            this.name = name;
            this.status = status;
        }

        private LessonGroupView toView() {
            return new LessonGroupView(id, name, status, List.copyOf(students));
        }
    }
    public record LessonTimeRange(UUID id, OffsetDateTime startAt, int durationMinutes) {}
    public record LessonRow(UUID id, LessonType lessonType, OffsetDateTime plannedStartAt,
                            int plannedDurationMinutes, String status, long version) {}
    public record OrderedWorkHour(UUID lessonId, OffsetDateTime accountingAt, int obligationMinutes) {}
    public record RecalculationInput(UUID workHourId, UUID lessonId, UUID ruleVersionId,
                                     OffsetDateTime accountingAt, int originalCountedMinutes,
                                     LessonOutcome outcome, int actualDurationMinutes,
                                     int plannedHeadcount, int actualAttendanceHeadcount,
                                     int teacherConfirmedHeadcount, LessonType lessonType) {}
    public record RuleSnapshot(UUID id, int versionNumber, CompensationRule rule) {}
    public record MonthAggregate(int confirmedEffectiveMinutes, int obligationMinutes,
                                 int performanceMinutes, long performancePayFen) {}
    public record SalaryMonthRow(UUID id, long configuredBaseSalaryFen, Long baseSalaryCandidateFen,
                                 Long confirmedBaseSalaryFen, int obligationTargetMinutes,
                                 String status, long version) {}
    public record TodayAggregate(int confirmedLessons, int actualMinutes,
                                 int attendanceCount, long performancePayFen) {}
    public record ConfirmationDetails(LessonView lesson, ConfirmationView confirmation,
                                      WorkHourRecordView workHour, PerformancePayView pay, UUID workspaceId) {}
}
