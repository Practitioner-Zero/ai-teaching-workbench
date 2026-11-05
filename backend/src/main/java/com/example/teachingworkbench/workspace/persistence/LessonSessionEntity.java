package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.example.teachingworkbench.compensation.domain.LessonType;

import java.time.OffsetDateTime;
import java.util.UUID;

@TableName("lesson_session")
public class LessonSessionEntity {
    @TableId
    private UUID id;
    private UUID workspaceId;
    private UUID subjectId;
    private UUID recurringScheduleId;
    private LessonType lessonType;
    private OffsetDateTime plannedStartAt;
    private int plannedDurationMinutes;
    private String status;
    private String source;
    private long version;
    private String idempotencyKey;
    private String cancellationReason;

    public LessonSessionEntity() {
    }

    public LessonSessionEntity(
            UUID id,
            UUID workspaceId,
            UUID subjectId,
            UUID recurringScheduleId,
            LessonType lessonType,
            OffsetDateTime plannedStartAt,
            int plannedDurationMinutes,
            String status,
            String source,
            String idempotencyKey) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.subjectId = subjectId;
        this.recurringScheduleId = recurringScheduleId;
        this.lessonType = lessonType;
        this.plannedStartAt = plannedStartAt;
        this.plannedDurationMinutes = plannedDurationMinutes;
        this.status = status;
        this.source = source;
        this.idempotencyKey = idempotencyKey;
    }

    public UUID getId() {
        return id;
    }

    public String getStatus() {
        return status;
    }

    public long getVersion() {
        return version;
    }
}
