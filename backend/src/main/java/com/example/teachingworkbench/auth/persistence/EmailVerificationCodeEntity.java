package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.OffsetDateTime;
import java.util.UUID;

@TableName("email_verification_code")
public class EmailVerificationCodeEntity {
    @TableId
    private UUID id;
    private String email;
    private String purpose;
    private String codeHash;
    private String clientIp;
    private OffsetDateTime expiresAt;
    private OffsetDateTime consumedAt;
    private int attemptCount;
    private OffsetDateTime createdAt;

    public EmailVerificationCodeEntity() {}

    public EmailVerificationCodeEntity(
            UUID id,
            String email,
            String purpose,
            String codeHash,
            String clientIp,
            OffsetDateTime expiresAt,
            OffsetDateTime createdAt) {
        this.id = id;
        this.email = email;
        this.purpose = purpose;
        this.codeHash = codeHash;
        this.clientIp = clientIp;
        this.expiresAt = expiresAt;
        this.createdAt = createdAt;
        this.attemptCount = 0;
    }

    public UUID getId() { return id; }
    public String getEmail() { return email; }
    public String getPurpose() { return purpose; }
    public String getCodeHash() { return codeHash; }
    public String getClientIp() { return clientIp; }
    public OffsetDateTime getExpiresAt() { return expiresAt; }
    public OffsetDateTime getConsumedAt() { return consumedAt; }
    public int getAttemptCount() { return attemptCount; }
    public OffsetDateTime getCreatedAt() { return createdAt; }
}
