package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.example.teachingworkbench.compensation.domain.LessonType;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

@TableName("recurring_schedule")
public class RecurringScheduleEntity {
    @TableId
    private UUID id;
    private UUID workspaceId;
    private UUID subjectId;
    private LessonType lessonType;
    private String recurrenceRule;
    private LocalTime plannedStartTime;
    private int plannedDurationMinutes;
    private LocalDate effectiveFrom;
    private LocalDate effectiveUntil;
    private String status;
    private String idempotencyKey;

    public RecurringScheduleEntity() {
    }

    public RecurringScheduleEntity(
            UUID id,
            UUID workspaceId,
            UUID subjectId,
            LessonType lessonType,
            String recurrenceRule,
            LocalTime plannedStartTime,
            int plannedDurationMinutes,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            String status,
            String idempotencyKey) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.subjectId = subjectId;
        this.lessonType = lessonType;
        this.recurrenceRule = recurrenceRule;
        this.plannedStartTime = plannedStartTime;
        this.plannedDurationMinutes = plannedDurationMinutes;
        this.effectiveFrom = effectiveFrom;
        this.effectiveUntil = effectiveUntil;
        this.status = status;
        this.idempotencyKey = idempotencyKey;
    }

    public UUID getId() {
        return id;
    }

    public UUID getWorkspaceId() {
        return workspaceId;
    }

    public LocalDate getEffectiveFrom() {
        return effectiveFrom;
    }

    public String getStatus() {
        return status;
    }
}
