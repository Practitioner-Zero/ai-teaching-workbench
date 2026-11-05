package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.shared.api.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;

/** Additional service identity; never replaces user or workspace authorization. */
@Component
public final class AgentServiceIdentity {
    public static final String HEADER = "X-Agent-Service-Token";
    private final byte[] expected;

    public AgentServiceIdentity(@Value("${app.agent.service-token:}") String token) {
        expected = valid(token) ? token.getBytes(StandardCharsets.US_ASCII) : null;
    }

    public void require(HttpServletRequest request) {
        if (expected == null) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "AGENT_SERVICE_UNAVAILABLE", "助手暂时无法保存和恢复进度，请稍后再试。");
        }
        var values = Collections.list(request.getHeaders(HEADER));
        if (values.size() != 1 || !valid(values.getFirst())
                || !MessageDigest.isEqual(expected, values.getFirst().getBytes(StandardCharsets.US_ASCII))) {
            throw new ApiException(HttpStatus.FORBIDDEN, "AGENT_SERVICE_FORBIDDEN", "此操作无法直接访问，请通过 AI 助手继续。");
        }
    }

    private static boolean valid(String token) {
        return token != null && token.matches("[0-9a-f]{64}");
    }
}
