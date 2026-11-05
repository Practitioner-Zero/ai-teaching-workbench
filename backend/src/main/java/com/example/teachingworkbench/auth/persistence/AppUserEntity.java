package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.util.UUID;

@TableName("app_user")
public class AppUserEntity {
    @TableId private UUID id;
    private String username;
    private String passwordHash;
    private String status;

    public AppUserEntity() {}
    public AppUserEntity(UUID id, String username, String passwordHash, String status) {
        this.id = id; this.username = username; this.passwordHash = passwordHash; this.status = status;
    }
    public UUID getId() { return id; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public String getStatus() { return status; }
}
