package com.example.teachingworkbench.auth.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public final class AuthApiModels {
    private AuthApiModels() {}
    public record Credentials(@NotBlank(message = "用户名不能为空") @Size(min = 3, max = 100, message = "用户名长度应为 3 至 100 个字符") String username,
                              @NotBlank(message = "密码不能为空") @Size(min = 8, max = 100, message = "密码长度应为 8 至 100 个字符") String password) {}
    public record RegisterRequest(
            @NotBlank(message = "用户名不能为空") @Size(min = 3, max = 100, message = "用户名长度应为 3 至 100 个字符") String username,
            @NotBlank(message = "密码不能为空") @Size(min = 8, max = 100, message = "密码长度应为 8 至 100 个字符") String password,
            @Size(max = 255, message = "邮箱格式过长") String email,
            @Size(max = 12, message = "验证码格式不正确") String emailCode) {}
    public record SendEmailCodeRequest(
            @NotBlank(message = "邮箱不能为空") @Size(max = 255) String email,
            @NotBlank(message = "验证码用途不能为空") String purpose) {}
    public record SendEmailCodeResponse(String maskedEmail, int cooldownSeconds, int expiresInSeconds, String devCode) {}
    public record BindEmailRequest(
            @NotBlank(message = "邮箱不能为空") @Size(max = 255) String email,
            @NotBlank(message = "验证码不能为空") @Size(min = 6, max = 6, message = "请输入 6 位数字验证码") String code) {}
    public record AuthConfigResponse(boolean emailVerificationRequired) {}
    public record UserView(UUID id, String username, String email, boolean emailVerified) {
        public UserView(UUID id, String username) { this(id, username, null, false); }
    }
    public record WorkspaceView(UUID id) {}
    public record MeResponse(UserView user, List<WorkspaceView> workspaces) {}
}
