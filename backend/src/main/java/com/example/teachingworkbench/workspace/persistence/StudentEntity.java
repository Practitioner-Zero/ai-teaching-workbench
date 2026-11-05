package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.util.UUID;

@TableName("student")
public class StudentEntity {
    @TableId
    private UUID id;
    private UUID workspaceId;
    private String displayName;
    private String disambiguationNote;
    private String status;

    public StudentEntity() {
    }

    public StudentEntity(
            UUID id,
            UUID workspaceId,
            String displayName,
            String disambiguationNote,
            String status) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.displayName = displayName;
        this.disambiguationNote = disambiguationNote;
        this.status = status;
    }

    public UUID getId() {
        return id;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getDisambiguationNote() {
        return disambiguationNote;
    }

    public String getStatus() {
        return status;
    }

    public void update(String displayName, String disambiguationNote, String status) {
        this.displayName = displayName;
        this.disambiguationNote = disambiguationNote;
        this.status = status;
    }
}
