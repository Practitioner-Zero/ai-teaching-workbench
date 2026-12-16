package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.auth.persistence.AppUserRepository;
import com.example.teachingworkbench.auth.persistence.EmailVerificationCodeEntity;
import com.example.teachingworkbench.auth.persistence.EmailVerificationCodeRepository;
import com.example.teachingworkbench.shared.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
public class EmailVerificationService {
    public static final String PURPOSE_REGISTER = "REGISTER";
    public static final String PURPOSE_BIND = "BIND";
    private static final int CODE_TTL_MINUTES = 10;
    private static final int COOLDOWN_SECONDS = 60;
    private static final int MAX_ATTEMPTS = 5;
    private static final int EMAIL_DAILY_LIMIT = 10;
    private static final int IP_HOURLY_LIMIT = 20;

    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,180}\\.[A-Za-z]{2,24}$");
    private static final Set<String> DISPOSABLE_DOMAINS = Set.of(
            "tempmail.com", "temp-mail.org", "10minutemail.com", "10minutemail.net",
            "guerrillamail.com", "guerrillamail.org", "sharklasers.com", "mailinator.com",
            "yopmail.com", "yopmail.fr", "trashmail.com", "dispostable.com",
            "maildrop.cc", "fakeinbox.com", "getnada.com", "mohmal.com",
            "throwawaymail.com", "mintemail.com", "mailnesia.com", "linshi-email.com",
            "bccto.me", "chacuo.net", "027168.com"
    );

    private final EmailVerificationCodeRepository codes;
    private final AppUserRepository users;
    private final EmailDeliveryService delivery;
    private final SecureRandom random = new SecureRandom();

    public EmailVerificationService(
            EmailVerificationCodeRepository codes,
            AppUserRepository users,
            EmailDeliveryService delivery) {
        this.codes = codes;
        this.users = users;
        this.delivery = delivery;
    }

    public String normalizeAndValidateEmail(String rawEmail) {
        String normalized = rawEmail == null ? "" : rawEmail.trim().toLowerCase(Locale.ROOT);
        if (normalized.isEmpty() || normalized.length() > 255 || !EMAIL_PATTERN.matcher(normalized).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL", "请填写有效的常用邮箱地址");
        }
        String domain = normalized.substring(normalized.indexOf('@') + 1);
        if (DISPOSABLE_DOMAINS.contains(domain)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "DISPOSABLE_EMAIL_NOT_ALLOWED", "暂不支持一次性临时邮箱，请使用 QQ、163 等常用邮箱");
        }
        return normalized;
    }

    @Transactional
    public SendCodeResult sendCode(String rawEmail, String rawPurpose, String clientIp) {
        String email = normalizeAndValidateEmail(rawEmail);
        String purpose = normalizePurpose(rawPurpose);

        if (users.findByEmail(email) != null) {
            throw new ApiException(HttpStatus.CONFLICT, "EMAIL_EXISTS", "该邮箱已绑定其他账号，请更换邮箱或直接登录");
        }

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        EmailVerificationCodeEntity latest = codes.findLatest(email, purpose);
        if (latest != null && latest.getCreatedAt() != null) {
            long elapsedSec = Duration.between(latest.getCreatedAt(), now).getSeconds();
            if (elapsedSec < COOLDOWN_SECONDS) {
                long remain = COOLDOWN_SECONDS - Math.max(0, elapsedSec);
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "EMAIL_CODE_COOLDOWN",
                        "验证码发送过于频繁，请 " + remain + " 秒后再试", Map.of("retryAfterSeconds", remain));
            }
        }
        if (codes.countByEmailSince(email, now.minusHours(24)) >= EMAIL_DAILY_LIMIT) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "EMAIL_CODE_DAILY_LIMIT",
                    "该邮箱今日验证码发送次数已达上限，请明天再试");
        }
        if (clientIp != null && !clientIp.isBlank() && codes.countByIpSince(clientIp, now.minusHours(1)) >= IP_HOURLY_LIMIT) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "IP_RATE_LIMITED",
                    "当前网络请求验证码过于频繁，请稍后再试");
        }

        String plainCode = String.format("%06d", random.nextInt(1_000_000));
        String codeHash = hashCode(email, purpose, plainCode);
        codes.insert(new EmailVerificationCodeEntity(
                UUID.randomUUID(), email, purpose, codeHash,
                clientIp == null ? null : clientIp.substring(0, Math.min(64, clientIp.length())),
                now.plusMinutes(CODE_TTL_MINUTES), now));

        String label = PURPOSE_REGISTER.equals(purpose) ? "注册账号" : "绑定邮箱";
        delivery.sendVerificationCode(email, plainCode, label, CODE_TTL_MINUTES);

        return new SendCodeResult(
                EmailDeliveryService.maskEmail(email),
                COOLDOWN_SECONDS,
                CODE_TTL_MINUTES * 60,
                delivery.shouldExposeDevCode() ? plainCode : null
        );
    }

    @Transactional
    public String verifyAndConsume(String rawEmail, String rawPurpose, String rawCode) {
        String email = normalizeAndValidateEmail(rawEmail);
        String purpose = normalizePurpose(rawPurpose);
        String code = rawCode == null ? "" : rawCode.trim();
        if (!code.matches("^\\d{6}$")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL_CODE", "请输入 6 位数字邮箱验证码");
        }

        EmailVerificationCodeEntity latest = codes.findLatest(email, purpose);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (latest == null || latest.getConsumedAt() != null || latest.getExpiresAt().isBefore(now)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "EMAIL_CODE_EXPIRED", "验证码不存在或已过期，请重新获取");
        }
        if (latest.getAttemptCount() >= MAX_ATTEMPTS) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "EMAIL_CODE_LOCKED", "验证码错误次数过多，请重新获取");
        }
        if (!latest.getCodeHash().equals(hashCode(email, purpose, code))) {
            codes.incrementAttempt(latest.getId());
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL_CODE", "邮箱验证码不正确，请核对后再试");
        }
        if (codes.markConsumed(latest.getId(), now) != 1) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "EMAIL_CODE_EXPIRED", "验证码已被使用，请重新获取");
        }
        return email;
    }

    private String normalizePurpose(String purpose) {
        if (PURPOSE_REGISTER.equalsIgnoreCase(purpose)) return PURPOSE_REGISTER;
        if (PURPOSE_BIND.equalsIgnoreCase(purpose)) return PURPOSE_BIND;
        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL_PURPOSE", "不支持的验证码用途");
    }

    private String hashCode(String email, String purpose, String code) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((email + ":" + purpose + ":" + code).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    public record SendCodeResult(String maskedEmail, int cooldownSeconds, int expiresInSeconds, String devCode) {}
}
