package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.shared.api.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Sends email verification codes via Resend HTTP API when configured, or logs to local console in dev mode.
 */
@Service
public class EmailDeliveryService {
    private static final Logger log = LoggerFactory.getLogger(EmailDeliveryService.class);
    private final String resendApiKey;
    private final String fromAddress;
    private final boolean exposeDevCode;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();

    public EmailDeliveryService(
            @Value("${app.mail.resend-api-key:}") String resendApiKey,
            @Value("${app.mail.from:课间 KEJIAN <onboarding@resend.dev>}") String fromAddress,
            @Value("${app.mail.expose-dev-code:true}") boolean exposeDevCode) {
        this.resendApiKey = resendApiKey == null ? "" : resendApiKey.trim();
        this.fromAddress = fromAddress == null || fromAddress.isBlank()
                ? "课间 KEJIAN <onboarding@resend.dev>" : fromAddress.trim();
        this.exposeDevCode = exposeDevCode;
    }

    public boolean isExternalDeliveryConfigured() {
        return !resendApiKey.isEmpty();
    }

    public boolean shouldExposeDevCode() {
        return !isExternalDeliveryConfigured() && exposeDevCode;
    }

    public void sendVerificationCode(String toEmail, String code, String purposeLabel, int ttlMinutes) {
        if (!isExternalDeliveryConfigured()) {
            log.info("[DEV MAIL] Verification code for {} ({}): {} (valid {} min)", maskEmail(toEmail), purposeLabel, code, ttlMinutes);
            return;
        }
        String subject = "【课间 KEJIAN】" + purposeLabel + "验证码：" + code;
        String html = "<div style=\"font-family:sans-serif;line-height:1.7;color:#1e293b\">"
                + "<h2 style=\"margin:0 0 12px\">课间 KEJIAN · 邮箱验证</h2>"
                + "<p>你正在进行<strong>" + purposeLabel + "</strong>，验证码为：</p>"
                + "<p style=\"font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0;color:#0f172a\">" + code + "</p>"
                + "<p style=\"color:#64748b;font-size:13px\">验证码 " + ttlMinutes + " 分钟内有效，请勿泄露给他人。如非本人操作请忽略本邮件。</p>"
                + "</div>";
        String payload = "{\"from\":" + jsonString(fromAddress)
                + ",\"to\":[" + jsonString(toEmail) + "]"
                + ",\"subject\":" + jsonString(subject)
                + ",\"html\":" + jsonString(html) + "}";
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.resend.com/emails"))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + resendApiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("Resend email delivery failed status={} body={}", response.statusCode(), response.body());
                throw new ApiException(HttpStatus.BAD_GATEWAY, "EMAIL_DELIVERY_FAILED", "验证码邮件发送失败，请稍后重试");
            }
        } catch (ApiException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Resend email delivery error: {}", ex.getMessage());
            throw new ApiException(HttpStatus.BAD_GATEWAY, "EMAIL_DELIVERY_FAILED", "验证码邮件发送失败，请稍后重试");
        }
    }

    public static String maskEmail(String email) {
        if (email == null) return "";
        int at = email.indexOf('@');
        if (at <= 1) return "***" + (at >= 0 ? email.substring(at) : "");
        String local = email.substring(0, at);
        String domain = email.substring(at);
        int visible = Math.min(2, local.length());
        return local.substring(0, visible) + "***" + domain;
    }

    private static String jsonString(String value) {
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> sb.append(c);
            }
        }
        return sb.append('"').toString();
    }
}
