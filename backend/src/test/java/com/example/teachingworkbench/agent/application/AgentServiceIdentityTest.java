package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.shared.api.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AgentServiceIdentityTest {
    private static final String TOKEN = "a".repeat(64); // Synthetic test-only credential.

    @Test
    void absentOrMalformedConfigurationFailsClosed() {
        for (String token : new String[]{null, "", "short", "a".repeat(63), "a".repeat(65), "A".repeat(64), TOKEN + "\n"}) {
            var identity = new AgentServiceIdentity(token);
            var error = assertThrows(ApiException.class, () -> identity.require(request(TOKEN)));
            assertThat(error.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            assertThat(error.code()).isEqualTo("AGENT_SERVICE_UNAVAILABLE");
            assertThat(error.getMessage()).doesNotContain(TOKEN);
            assertThat(error.details()).isEmpty();
        }
    }

    @Test
    void rejectsMissingWrongMalformedAndDuplicateHeaders() {
        var identity = new AgentServiceIdentity(TOKEN);
        for (String token : new String[]{null, "", "b".repeat(64), "a".repeat(63), "a".repeat(65),
                "A".repeat(64), TOKEN + "\n", TOKEN + "," + TOKEN, " " + TOKEN}) {
            forbidden(identity, request(token));
        }
        var duplicate = request(TOKEN);
        duplicate.addHeader(AgentServiceIdentity.HEADER, TOKEN);
        forbidden(identity, duplicate);
    }

    @Test
    void acceptsOnlyTheConfiguredIdentity() {
        assertDoesNotThrow(() -> new AgentServiceIdentity(TOKEN).require(request(TOKEN)));
    }

    private void forbidden(AgentServiceIdentity identity, MockHttpServletRequest request) {
        var error = assertThrows(ApiException.class, () -> identity.require(request));
        assertThat(error.status()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(error.code()).isEqualTo("AGENT_SERVICE_FORBIDDEN");
        assertThat(error.getMessage()).doesNotContain(TOKEN);
        assertThat(error.details()).isEmpty();
    }

    private MockHttpServletRequest request(String token) {
        var request = new MockHttpServletRequest();
        if (token != null) request.addHeader(AgentServiceIdentity.HEADER, token);
        return request;
    }
}
