package com.example.teachingworkbench.auth.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public final class AuthApiModels {
    private AuthApiModels() {}
    public record Credentials(@NotBlank(message = "用户名不能为空") @Size(min = 3, max = 100, message = "用户名长度应为 3 至 100 个字符") String username,
                              @NotBlank(message = "密码不能为空") @Size(min = 8, max = 100, message = "密码长度应为 8 至 100 个字符") String password) {}
    public record UserView(UUID id, String username) {}
    public record WorkspaceView(UUID id) {}
    public record MeResponse(UserView user, List<WorkspaceView> workspaces) {}
}
