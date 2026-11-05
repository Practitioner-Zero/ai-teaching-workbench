package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.OffsetDateTime;
import java.util.UUID;

@TableName("user_session")
public class UserSessionEntity {
    @TableId private UUID id;
    private UUID userId;
    private String tokenHash;
    private OffsetDateTime expiresAt;
    public UserSessionEntity() {}
    public UserSessionEntity(UUID id, UUID userId, String tokenHash, OffsetDateTime expiresAt) {
        this.id=id; this.userId=userId; this.tokenHash=tokenHash; this.expiresAt=expiresAt;
    }
    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getTokenHash() { return tokenHash; }
    public OffsetDateTime getExpiresAt() { return expiresAt; }
}
