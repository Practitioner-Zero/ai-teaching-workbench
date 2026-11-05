package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.util.UUID;

@TableName("teacher_workspace")
public class TeacherWorkspaceEntity {
    @TableId
    private UUID id;
    private String teacherExternalId;
    private String timezone;
    private short weekStartsOn;
    private String bootstrapIdempotencyKey;
    private UUID ownerUserId;

    public TeacherWorkspaceEntity() {
    }

    public TeacherWorkspaceEntity(
            UUID id,
            String teacherExternalId,
            String timezone,
            short weekStartsOn,
            String bootstrapIdempotencyKey) {
        this.id = id;
        this.teacherExternalId = teacherExternalId;
        this.timezone = timezone;
        this.weekStartsOn = weekStartsOn;
        this.bootstrapIdempotencyKey = bootstrapIdempotencyKey;
    }

    public UUID getId() {
        return id;
    }

    public String getTeacherExternalId() {
        return teacherExternalId;
    }

    public String getTimezone() {
        return timezone;
    }

    public short getWeekStartsOn() {
        return weekStartsOn;
    }

    public UUID getOwnerUserId() {
        return ownerUserId;
    }

    public void setOwnerUserId(UUID ownerUserId) {
        this.ownerUserId = ownerUserId;
    }
}
