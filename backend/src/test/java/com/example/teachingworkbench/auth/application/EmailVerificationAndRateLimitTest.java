package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import com.example.teachingworkbench.auth.persistence.AppUserRepository;
import com.example.teachingworkbench.auth.persistence.EmailVerificationCodeEntity;
import com.example.teachingworkbench.auth.persistence.EmailVerificationCodeRepository;
import com.example.teachingworkbench.auth.persistence.UserSessionRepository;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EmailVerificationAndRateLimitTest {
    @Mock private EmailVerificationCodeRepository codeRepo;
    @Mock private AppUserRepository userRepo;
    @Mock private UserSessionRepository sessionRepo;
    @Mock private TeacherWorkspaceRepository workspaceRepo;

    private EmailDeliveryService delivery;
    private EmailVerificationService verification;

    @BeforeEach
    void setUp() {
        delivery = new EmailDeliveryService("", "课间 <noreply@example.com>", true);
        verification = new EmailVerificationService(codeRepo, userRepo, delivery);
        lenient().when(userRepo.findByEmail(any())).thenReturn(null);
        lenient().when(codeRepo.countByEmailSince(any(), any())).thenReturn(0L);
        lenient().when(codeRepo.countByIpSince(any(), any())).thenReturn(0L);
    }

    @Test
    void blocksDisposableEmailsAndInvalidFormats() {
        ApiException invalid = assertThrows(ApiException.class,
                () -> verification.sendCode("not-an-email", "REGISTER", "1.2.3.4"));
        assertEquals("INVALID_EMAIL", invalid.code());

        ApiException disposable = assertThrows(ApiException.class,
                () -> verification.sendCode("bot@tempmail.com", "REGISTER", "1.2.3.4"));
        assertEquals("DISPOSABLE_EMAIL_NOT_ALLOWED", disposable.code());

        ApiException disposable2 = assertThrows(ApiException.class,
                () -> verification.sendCode("spam@yopmail.com", "REGISTER", "1.2.3.4"));
        assertEquals("DISPOSABLE_EMAIL_NOT_ALLOWED", disposable2.code());
    }

    @Test
    void enforcesCooldownDailyLimitAndIpHourlyLimit() {
        when(codeRepo.findLatest("teacher@qq.com", "REGISTER")).thenReturn(
                new EmailVerificationCodeEntity(UUID.randomUUID(), "teacher@qq.com", "REGISTER", "hash",
                        "1.2.3.4", OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(10), OffsetDateTime.now(ZoneOffset.UTC).minusSeconds(15)));
        ApiException cooldown = assertThrows(ApiException.class,
                () -> verification.sendCode("teacher@qq.com", "REGISTER", "1.2.3.4"));
        assertEquals("EMAIL_CODE_COOLDOWN", cooldown.code());

        when(codeRepo.findLatest("teacher@qq.com", "REGISTER")).thenReturn(null);
        when(codeRepo.countByEmailSince(eq("teacher@qq.com"), any())).thenReturn(10L);
        ApiException daily = assertThrows(ApiException.class,
                () -> verification.sendCode("teacher@qq.com", "REGISTER", "1.2.3.4"));
        assertEquals("EMAIL_CODE_DAILY_LIMIT", daily.code());

        when(codeRepo.countByEmailSince(eq("teacher@qq.com"), any())).thenReturn(0L);
        when(codeRepo.countByIpSince(eq("1.2.3.4"), any())).thenReturn(20L);
        ApiException ipLimit = assertThrows(ApiException.class,
                () -> verification.sendCode("teacher@qq.com", "REGISTER", "1.2.3.4"));
        assertEquals("IP_RATE_LIMITED", ipLimit.code());
    }

    @Test
    void sendsVerifiesConsumesAndRejectsWrongCode() {
        var sent = verification.sendCode("Teacher@QQ.com", "REGISTER", "10.0.0.1");
        assertNotNull(sent.devCode());
        assertTrue(sent.devCode().matches("^\\d{6}$"));
        assertEquals("te***@qq.com", sent.maskedEmail());

        ArgumentCaptor<EmailVerificationCodeEntity> captor = ArgumentCaptor.forClass(EmailVerificationCodeEntity.class);
        verify(codeRepo).insert(captor.capture());
        EmailVerificationCodeEntity stored = captor.getValue();

        when(codeRepo.findLatest("teacher@qq.com", "REGISTER")).thenReturn(stored);
        ApiException wrong = assertThrows(ApiException.class,
                () -> verification.verifyAndConsume("teacher@qq.com", "REGISTER", "000000".equals(sent.devCode()) ? "111111" : "000000"));
        assertEquals("INVALID_EMAIL_CODE", wrong.code());
        verify(codeRepo).incrementAttempt(stored.getId());

        when(codeRepo.markConsumed(eq(stored.getId()), any())).thenReturn(1);
        String verified = verification.verifyAndConsume("teacher@qq.com", "REGISTER", sent.devCode());
        assertEquals("teacher@qq.com", verified);
    }

    @Test
    void authRateLimitBlocksExcessiveRegisterAndLoginAttempts() {
        AuthRateLimitService limiter = new AuthRateLimitService(2, 3);
        limiter.checkRegisterIp("9.9.9.9");
        limiter.checkRegisterIp("9.9.9.9");
        ApiException regLimit = assertThrows(ApiException.class, () -> limiter.checkRegisterIp("9.9.9.9"));
        assertEquals("AUTH_RATE_LIMITED", regLimit.code());

        limiter.checkLoginIp("8.8.8.8");
        limiter.checkLoginIp("8.8.8.8");
        limiter.checkLoginIp("8.8.8.8");
        ApiException loginLimit = assertThrows(ApiException.class, () -> limiter.checkLoginIp("8.8.8.8"));
        assertEquals("AUTH_RATE_LIMITED", loginLimit.code());
    }

    @Test
    void authServiceEnforcesRequiredEmailVerificationAndBindsEmail() {
        AuthService strictAuth = new AuthService(userRepo, sessionRepo, workspaceRepo, verification, true);
        ApiException missing = assertThrows(ApiException.class,
                () -> strictAuth.register("new_teacher", "StrongPass123!", null, null));
        assertEquals("EMAIL_REQUIRED", missing.code());

        UUID userId = UUID.randomUUID();
        AppUserEntity existingUser = new AppUserEntity(userId, "old_teacher", "hash", "ACTIVE");
        when(userRepo.selectById(userId)).thenReturn(existingUser);

        var sent = verification.sendCode("lin@163.com", "BIND", "10.0.0.2");
        ArgumentCaptor<EmailVerificationCodeEntity> captor = ArgumentCaptor.forClass(EmailVerificationCodeEntity.class);
        verify(codeRepo).insert(captor.capture());
        when(codeRepo.findLatest("lin@163.com", "BIND")).thenReturn(captor.getValue());
        when(codeRepo.markConsumed(eq(captor.getValue().getId()), any())).thenReturn(1);

        AppUserEntity bound = strictAuth.bindEmail(userId, "lin@163.com", sent.devCode());
        assertEquals("lin@163.com", bound.getEmail());
        assertTrue(bound.isEmailVerified());
    }
}
