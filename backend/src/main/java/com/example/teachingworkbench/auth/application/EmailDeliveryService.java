package com.example.teachingworkbench.auth.application;

import com.example.teachingworkbench.shared.api.ApiException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Properties;

/**
 * Sends email verification codes via:
 * 1) SMTP (QQ Mail / 163 Mail / Gmail SSL 465 or STARTTLS 587) when app.mail.smtp.host + username + password are set;
 * 2) Resend HTTP API when app.mail.resend-api-key is set;
 * 3) Local dev console fallback (optionally exposing devCode) when no external mail provider is configured.
 */
@Service
public class EmailDeliveryService {
    private static final Logger log = LoggerFactory.getLogger(EmailDeliveryService.class);
    private final String smtpHost;
    private final int smtpPort;
    private final String smtpUsername;
    private final String smtpPassword;
    private final boolean smtpSsl;
    private final String resendApiKey;
    private final String fromAddress;
    private final String fromName;
    private final boolean exposeDevCode;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();

    public EmailDeliveryService(String resendApiKey, String fromAddress, boolean exposeDevCode) {
        this("", 465, "", "", true, resendApiKey, fromAddress, "课间 KEJIAN", exposeDevCode);
    }

    @Autowired
    public EmailDeliveryService(
            @Value("${app.mail.smtp.host:}") String smtpHost,
            @Value("${app.mail.smtp.port:465}") int smtpPort,
            @Value("${app.mail.smtp.username:}") String smtpUsername,
            @Value("${app.mail.smtp.password:}") String smtpPassword,
            @Value("${app.mail.smtp.ssl:true}") boolean smtpSsl,
            @Value("${app.mail.resend-api-key:}") String resendApiKey,
            @Value("${app.mail.from:}") String fromAddress,
            @Value("${app.mail.from-name:课间 KEJIAN}") String fromName,
            @Value("${app.mail.expose-dev-code:true}") boolean exposeDevCode) {
        this.smtpHost = trim(smtpHost);
        this.smtpPort = smtpPort > 0 ? smtpPort : 465;
        this.smtpUsername = trim(smtpUsername);
        this.smtpPassword = trim(smtpPassword);
        this.smtpSsl = smtpSsl;
        this.resendApiKey = trim(resendApiKey);
        String resolvedFrom = trim(fromAddress);
        this.fromAddress = !resolvedFrom.isEmpty() ? resolvedFrom : (!this.smtpUsername.isEmpty() ? this.smtpUsername : "onboarding@resend.dev");
        this.fromName = trim(fromName).isEmpty() ? "课间 KEJIAN" : trim(fromName);
        this.exposeDevCode = exposeDevCode;
    }

    public boolean isSmtpConfigured() {
        return !smtpHost.isEmpty() && !smtpUsername.isEmpty() && !smtpPassword.isEmpty();
    }

    public boolean isExternalDeliveryConfigured() {
        return isSmtpConfigured() || !resendApiKey.isEmpty();
    }

    public boolean shouldExposeDevCode() {
        return !isExternalDeliveryConfigured() && exposeDevCode;
    }

    public void sendVerificationCode(String toEmail, String code, String purposeLabel, int ttlMinutes) {
        String subject = "【课间 KEJIAN】" + purposeLabel + "验证码：" + code;
        String html = buildHtml(code, purposeLabel, ttlMinutes);
        if (isSmtpConfigured()) {
            sendViaSmtp(toEmail, subject, html);
            return;
        }
        if (!resendApiKey.isEmpty()) {
            sendViaResend(toEmail, subject, html);
            return;
        }
        log.info("[DEV MAIL] Verification code for {} ({}): {} (valid {} min)", maskEmail(toEmail), purposeLabel, code, ttlMinutes);
    }

    private void sendViaSmtp(String toEmail, String subject, String html) {
        try {
            JavaMailSenderImpl sender = new JavaMailSenderImpl();
            sender.setHost(smtpHost);
            sender.setPort(smtpPort);
            sender.setUsername(smtpUsername);
            sender.setPassword(smtpPassword);
            sender.setDefaultEncoding(StandardCharsets.UTF_8.name());

            Properties props = sender.getJavaMailProperties();
            props.put("mail.transport.protocol", "smtp");
            props.put("mail.smtp.auth", "true");
            props.put("mail.smtp.connectiontimeout", "10000");
            props.put("mail.smtp.timeout", "10000");
            props.put("mail.smtp.writetimeout", "10000");
            if (smtpSsl || smtpPort == 465) {
                props.put("mail.smtp.ssl.enable", "true");
                props.put("mail.smtp.socketFactory.class", "javax.net.ssl.SSLSocketFactory");
            } else {
                props.put("mail.smtp.starttls.enable", "true");
            }

            MimeMessage mime = sender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mime, false, StandardCharsets.UTF_8.name());
            helper.setFrom(new InternetAddress(fromAddress, fromName, StandardCharsets.UTF_8.name()));
            helper.setTo(toEmail);
            helper.setSubject(subject);
            helper.setText(html, true);
            sender.send(mime);
            log.info("[SMTP MAIL] Sent verification code to {} via {}:{}", maskEmail(toEmail), smtpHost, smtpPort);
        } catch (Exception ex) {
            log.warn("SMTP email delivery failed host={} error={}", smtpHost, ex.getMessage());
            throw new ApiException(HttpStatus.BAD_GATEWAY, "EMAIL_DELIVERY_FAILED", "验证码邮件发送失败，请检查发信邮箱配置或稍后重试");
        }
    }

    private void sendViaResend(String toEmail, String subject, String html) {
        String formattedFrom = fromAddress.contains("<") ? fromAddress : (fromName + " <" + fromAddress + ">");
        String payload = "{\"from\":" + jsonString(formattedFrom)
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

    private static String buildHtml(String code, String purposeLabel, int ttlMinutes) {
        return "<div style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.7;color:#1e293b;max-width:480px;margin:0 auto;padding:20px\">"
                + "<h2 style=\"margin:0 0 12px;color:#0f172a\">课间 KEJIAN · 邮箱验证</h2>"
                + "<p>你正在进行<strong>" + purposeLabel + "</strong>，本次验证码为：</p>"
                + "<p style=\"font-size:30px;font-weight:700;letter-spacing:8px;margin:18px 0;color:#0f172a;background:#f1f5f9;padding:14px 18px;border-radius:12px;text-align:center\">" + code + "</p>"
                + "<p style=\"color:#64748b;font-size:13px\">验证码 " + ttlMinutes + " 分钟内有效，请勿泄露给他人。如非本人操作请忽略本邮件。</p>"
                + "</div>";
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

    private static String trim(String value) {
        return value == null ? "" : value.trim();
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
