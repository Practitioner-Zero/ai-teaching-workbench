package com.example.teachingworkbench.workspace.persistence;

import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.LessonType;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;

@Repository
public class WorkbenchCommandRepository {
    private final WorkbenchWriteMapper mapper;

    public WorkbenchCommandRepository(WorkbenchWriteMapper mapper) {
        this.mapper = mapper;
    }

    public void insertLessonParticipant(UUID lessonId, UUID studentId) {
        mapper.insertLessonParticipant(lessonId, studentId);
    }

    public void replaceLessonGroupMembers(UUID groupId, List<UUID> studentIds) {
        mapper.deleteLessonGroupMembers(groupId);
        studentIds.forEach(studentId -> mapper.insertLessonGroupMember(groupId, studentId));
    }

    public void insertRecurringScheduleParticipant(UUID scheduleId, UUID studentId) {
        mapper.insertRecurringScheduleParticipant(scheduleId, studentId);
    }

    public void insertGroupRateBand(GroupRateBandInsert band) {
        mapper.insertGroupRateBand(new WorkbenchWriteMapper.GroupRateBandInsert(
                band.id(), band.ruleVersionId(), band.minHeadcount(), band.maxHeadcount(), band.hourlyRateFen()));
    }

    public void insertOutcomePolicy(OutcomePolicyInsert policy) {
        mapper.insertOutcomePolicy(new WorkbenchWriteMapper.OutcomePolicyInsert(
                policy.id(), policy.ruleVersionId(), policy.outcome().name(),
                policy.countsTowardObligation(), policy.eligibleForPerformance()));
    }

    public void insertConfirmation(
            UUID confirmationId, UUID workspaceId, UUID lessonId, String idempotencyKey,
            LessonOutcome outcome, OffsetDateTime actualStartAt, int actualDurationMinutes,
            int plannedHeadcount, int actualAttendanceHeadcount, int teacherConfirmedHeadcount,
            String note) {
        mapper.insertConfirmation(new WorkbenchWriteMapper.ConfirmationInsert(
                confirmationId, workspaceId, lessonId, idempotencyKey, outcome.name(), actualStartAt,
                actualDurationMinutes, plannedHeadcount, actualAttendanceHeadcount,
                teacherConfirmedHeadcount, note));
    }

    public void insertConfirmationAttendees(UUID confirmationId, List<UUID> attendeeIds) {
        attendeeIds.forEach(attendeeId -> mapper.insertConfirmationAttendee(confirmationId, attendeeId));
    }

    public void insertWorkHour(
            UUID workHourId, UUID workspaceId, UUID lessonId, UUID confirmationId,
            UUID ruleVersionId, OffsetDateTime accountingAt, YearMonth salaryMonth,
            int plannedMinutes, int actualMinutes, int countedMinutes,
            int obligationMinutes, int performanceMinutes, String status) {
        mapper.insertWorkHour(new WorkbenchWriteMapper.WorkHourInsert(
                workHourId, workspaceId, lessonId, confirmationId, ruleVersionId, accountingAt,
                salaryMonth.atDay(1), plannedMinutes, actualMinutes, countedMinutes,
                obligationMinutes, performanceMinutes, status));
    }

    public void insertPerformancePay(
            UUID payEntryId, UUID workspaceId, UUID lessonId, UUID workHourId,
            UUID ruleVersionId, LessonType lessonType, int billableHeadcount,
            int performanceMinutes, Long hourlyRateFen, Long amountFen,
            String calculationStatus, String blockReason, String status) {
        mapper.insertPerformancePay(new WorkbenchWriteMapper.PerformancePayInsert(
                payEntryId, workspaceId, lessonId, workHourId, ruleVersionId, lessonType.name(),
                billableHeadcount, performanceMinutes, hourlyRateFen, amountFen,
                calculationStatus, blockReason, status));
    }

    public int updateLessonStatus(UUID lessonId, UUID workspaceId, long expectedVersion, String status) {
        return mapper.updateLessonStatus(lessonId, workspaceId, expectedVersion, status);
    }

    public int updateScheduledLesson(
            UUID lessonId, UUID workspaceId, long expectedVersion, UUID subjectId,
            LessonType lessonType, OffsetDateTime plannedStartAt,
            int plannedDurationMinutes, List<UUID> participantIds) {
        int updated = mapper.updateScheduledLesson(new WorkbenchWriteMapper.ScheduledLessonUpdate(
                lessonId, workspaceId, expectedVersion, subjectId, lessonType.name(),
                plannedStartAt, plannedDurationMinutes));
        if (updated == 0) {
            return 0;
        }
        mapper.deleteLessonParticipants(lessonId);
        participantIds.forEach(studentId -> mapper.insertLessonParticipant(lessonId, studentId));
        return updated;
    }

    public int cancelScheduledLesson(UUID lessonId, UUID workspaceId, long expectedVersion, String reason) {
        return mapper.cancelScheduledLesson(lessonId, workspaceId, expectedVersion, reason);
    }

    public int endRecurringSchedule(UUID workspaceId, UUID scheduleId, LocalDate effectiveUntil) {
        return mapper.endRecurringSchedule(scheduleId, workspaceId, effectiveUntil);
    }

    public int cancelFutureRecurringLessons(UUID workspaceId, UUID scheduleId, OffsetDateTime fromExclusive, String reason) {
        return mapper.cancelFutureRecurringLessons(scheduleId, workspaceId, fromExclusive, reason);
    }

    public void insertSalaryMonth(
            UUID id, UUID workspaceId, YearMonth month, long configuredBaseSalaryFen,
            long candidateSalaryFen, Long confirmedSalaryFen,
            int obligationTargetMinutes, String status) {
        mapper.insertSalaryMonth(new WorkbenchWriteMapper.SalaryMonthInsert(
                id, workspaceId, month.atDay(1), configuredBaseSalaryFen, candidateSalaryFen,
                confirmedSalaryFen, obligationTargetMinutes, status));
    }

    public void updateSalaryMonth(
            UUID id, long configuredBaseSalaryFen, long candidateSalaryFen,
            Long confirmedSalaryFen, int obligationTargetMinutes, String status) {
        mapper.updateSalaryMonth(new WorkbenchWriteMapper.SalaryMonthUpdate(
                id, configuredBaseSalaryFen, candidateSalaryFen,
                confirmedSalaryFen, obligationTargetMinutes, status));
    }

    public int confirmBaseSalary(
            UUID id, UUID workspaceId, long confirmedSalaryFen, long expectedVersion) {
        return mapper.confirmBaseSalary(id, workspaceId, confirmedSalaryFen, expectedVersion);
    }

    public void insertBaseSalaryAdjustment(
            UUID workspaceId, UUID salaryMonthId, String reason, long amountDeltaFen) {
        mapper.insertBaseSalaryAdjustment(
                UUID.randomUUID(), workspaceId, salaryMonthId, reason, amountDeltaFen);
    }

    public void insertPerformancePayAdjustment(
            UUID workspaceId, UUID performancePayId, String reason, long amountDeltaFen) {
        mapper.insertPerformancePayAdjustment(
                UUID.randomUUID(), workspaceId, performancePayId, reason, amountDeltaFen);
    }

    public void insertWorkHourAdjustment(UUID workspaceId, UUID lessonId, UUID workHourId, String reason, int minuteDelta) {
        mapper.insertWorkHourAdjustment(UUID.randomUUID(), workspaceId, lessonId, workHourId, reason, minuteDelta);
    }

    public void upsertWorkHourRecalculation(
            UUID workspaceId, UUID workHourId, int countedMinutes, int obligationMinutes,
            int performanceMinutes, Long performancePayFen) {
        var row = new WorkbenchWriteMapper.WorkHourRecalculationUpsert(
                workHourId, workspaceId, countedMinutes, obligationMinutes, performanceMinutes, performancePayFen);
        if (mapper.updateWorkHourRecalculation(row) == 0) {
            mapper.insertWorkHourRecalculation(row);
        }
    }

    public record GroupRateBandInsert(
            UUID id, UUID ruleVersionId, int minHeadcount, int maxHeadcount, long hourlyRateFen) {}

    public record OutcomePolicyInsert(
            UUID id, UUID ruleVersionId, LessonOutcome outcome,
            boolean countsTowardObligation, boolean eligibleForPerformance) {}
}
