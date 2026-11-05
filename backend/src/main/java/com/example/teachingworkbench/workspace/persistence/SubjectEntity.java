package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.util.UUID;

@TableName("subject")
public class SubjectEntity {
    @TableId
    private UUID id;
    private UUID workspaceId;
    private String name;
    private String status;

    public SubjectEntity() {
    }

    public SubjectEntity(UUID id, UUID workspaceId, String name, String status) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.name = name;
        this.status = status;
    }

    public UUID getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getStatus() {
        return status;
    }

    public void update(String name, String status) {
        this.name = name;
        this.status = status;
    }
}
