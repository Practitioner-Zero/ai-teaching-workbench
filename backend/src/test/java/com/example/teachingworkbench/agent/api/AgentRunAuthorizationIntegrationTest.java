package com.example.teachingworkbench.agent.api;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.auth.enabled=true",
        "app.agent.service-token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "spring.datasource.url=jdbc:h2:mem:agent_run_authorization;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AgentRunAuthorizationIntegrationTest {
    private static final String HEADER = "X-Agent-Service-Token";
    private static final String TOKEN = "a".repeat(64); // Synthetic test-only credential.
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @Test
    void requiresBothServiceAndWorkspaceUserAndNeverExposesRecoveryToBrowsers() throws Exception {
        Cookie owner = register("run-owner");
        String bootstrap = """
                {
                  "teacherExternalId":"%s", "timezone":"Asia/Shanghai", "weekStartsOn":1,
                  "students":[{"displayName":"Test student"}], "subjects":[{"name":"Test subject"}],
                  "compensationRule":{
                    "effectiveFrom":"2026-08-01", "monthlyBaseSalaryFen":500000, "monthlyObligationMinutes":60,
                    "bottomSalaryStrategy":"FULL", "shortfallDeductionPerHourFen":0, "durationBasis":"ACTUAL",
                    "thresholdStrategy":"SPLIT_BY_MINUTE", "headcountBasis":"ACTUAL_ATTENDANCE",
                    "oneToOneHourlyRateFen":12000, "groupRateBands":[], "outcomePolicies":[]
                  }
                }
                """.formatted(UUID.randomUUID());
        String workspace = json.readTree(mvc.perform(post("/api/workspaces/bootstrap")
                        .cookie(owner).header("X-Requested-With", "XMLHttpRequest")
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON).content(bootstrap))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                .path("workspace").path("id").asText();
        Cookie other = register("run-other");
        String endpoint = "/api/workspaces/" + workspace + "/agent/runs";
        UUID requestId = UUID.randomUUID();
        UUID conversation = UUID.randomUUID();
        String claim = json.writeValueAsString(Map.of("conversationId", conversation,
                "fingerprint", "c".repeat(64), "inputJson", "{\"message\":\"Private request\"}"));
        String finish = json.writeValueAsString(Map.of("ownerToken", UUID.randomUUID(),
                "state", "COMPLETED", "resultJson", "{\"answer\":\"Private result\"}"));

        // Every endpoint enforces user identity first, then workspace ownership and service identity.
        denied(endpoint, requestId, conversation, claim, finish, null, TOKEN, 401, "UNAUTHENTICATED");
        denied(endpoint, requestId, conversation, claim, finish, other, TOKEN, 403, "WORKSPACE_FORBIDDEN");
        denied(endpoint, requestId, conversation, claim, finish, owner, null, 403, "AGENT_SERVICE_FORBIDDEN");
        denied(endpoint, requestId, conversation, claim, finish, owner, "b".repeat(64), 403, "AGENT_SERVICE_FORBIDDEN");
        mvc.perform(post(endpoint + "/{id}/claim", requestId).cookie(owner).header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(claim))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("WORKSPACE_FORBIDDEN"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_run", Integer.class)).isZero();

        String claimed = mvc.perform(post(endpoint + "/{id}/claim", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(claim))
                .andExpect(status().isOk()).andExpect(jsonPath("$.claimed").value(true))
                .andReturn().getResponse().getContentAsString();
        String ownerToken = json.readTree(claimed).path("ownerToken").asText();
        String checkpoint = json.writeValueAsString(Map.of("ownerToken", ownerToken,
                "expectedVersion", 0, "checkpointJson", "{\"privateStep\":\"Checkpoint secret\"}"));
        mvc.perform(put(endpoint + "/{id}/checkpoint", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(checkpoint))
                .andExpect(status().isOk()).andExpect(jsonPath("$.checkpointVersion").value(1));
        mvc.perform(put(endpoint + "/{id}/checkpoint", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(checkpoint))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("AGENT_RUN_CHANGED"));
        String resume = json.writeValueAsString(Map.of("conversationId", conversation));
        mvc.perform(post(endpoint + "/{id}/resume", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(resume))
                .andExpect(status().isConflict());
        jdbc.update("UPDATE agent_run SET lease_until=DATEADD(SECOND,-1,CURRENT_TIMESTAMP) WHERE request_id=?", requestId);
        // Expired owners cannot extend their own lease or finish before a replacement claims it.
        mvc.perform(put(endpoint + "/{id}/checkpoint", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("ownerToken", ownerToken,
                                "expectedVersion", 1, "checkpointJson", "{}"))))
                .andExpect(status().isConflict());
        mvc.perform(put(endpoint + "/{id}/result", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("ownerToken", ownerToken,
                                "state", "COMPLETED", "resultJson", "{}"))))
                .andExpect(status().isConflict());
        String recovered = mvc.perform(post(endpoint + "/{id}/resume", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(resume))
                .andExpect(status().isOk()).andExpect(jsonPath("$.checkpointVersion").value(1))
                .andReturn().getResponse().getContentAsString();
        String oldOwnerToken = ownerToken;
        ownerToken = json.readTree(recovered).path("ownerToken").asText();
        assertThat(ownerToken).isNotEqualTo(oldOwnerToken);
        mvc.perform(put(endpoint + "/{id}/checkpoint", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("ownerToken", oldOwnerToken,
                                "expectedVersion", 1, "checkpointJson", "{}"))))
                .andExpect(status().isConflict());
        mvc.perform(put(endpoint + "/{id}/result", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("ownerToken", oldOwnerToken,
                                "state", "COMPLETED", "resultJson", "{}"))))
                .andExpect(status().isConflict());
        String ruleId = UUID.randomUUID().toString();
        Map<String, String> source = Map.of("ruleId", ruleId, "title", "Leave policy",
                "content", "Approved leave requires review.", "updatedAt", "2026-11-03T00:00:00Z",
                "retrievedAt", "2026-11-03T01:00:00Z");
        String savedResult = json.writeValueAsString(Map.of("version", 1,
                "response", Map.of("answer", "Private result", "mode", "QUERY_OR_CANDIDATE", "traceId", "test-trace",
                        "knowledgeSources", List.of(source), "internalDiagnostic", "Private diagnostic"),
                "pending", Map.of("originalMessage", "Internal checkpoint")));
        finish = json.writeValueAsString(Map.of("ownerToken", ownerToken, "state", "COMPLETED", "resultJson", savedResult));
        mvc.perform(put(endpoint + "/{id}/result", requestId).cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(HEADER, TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(finish))
                .andExpect(status().isOk()).andExpect(jsonPath("$.state").value("COMPLETED"));
        mvc.perform(get(endpoint + "/conversations/{id}/latest", conversation).cookie(owner).header(HEADER, TOKEN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run.resultJson").value(savedResult));
        mvc.perform(get(endpoint + "/conversations/{conversation}/{request}", conversation, requestId)
                        .cookie(owner).header(HEADER, TOKEN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run.resultJson").value(savedResult));
        mvc.perform(get(endpoint + "/conversations/{conversation}/{request}", UUID.randomUUID(), requestId)
                        .cookie(owner).header(HEADER, TOKEN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run").isEmpty());

        // Existing completed records remain protected, including reads and attempted overwrites.
        denied(endpoint, requestId, conversation, claim, finish, owner, null, 403, "AGENT_SERVICE_FORBIDDEN");
        denied(endpoint, requestId, conversation, claim, finish, other, TOKEN, 403, "WORKSPACE_FORBIDDEN");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_run", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT result_json FROM agent_run WHERE workspace_id=? AND request_id=?",
                String.class, UUID.fromString(workspace), requestId)).isEqualTo(savedResult);

        String publicEndpoint = "/api/workspaces/" + workspace + "/agent/conversations";
        mvc.perform(get(publicEndpoint)).andExpect(status().isUnauthorized());
        mvc.perform(get(publicEndpoint).cookie(other)).andExpect(status().isForbidden());
        mvc.perform(get(publicEndpoint + "/{id}", conversation).cookie(other)).andExpect(status().isForbidden());
        mvc.perform(get(publicEndpoint).cookie(owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].conversationId").value(conversation.toString()))
                .andExpect(jsonPath("$.items[0].title").value("Private request"));
        String publicHistory = mvc.perform(get(publicEndpoint + "/{id}", conversation).cookie(owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].message").value("Private request"))
                .andExpect(jsonPath("$.items[0].response.answer").value("Private result"))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources.length()").value(1))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources[0].ruleId").value(ruleId))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources[0].title").value(source.get("title")))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources[0].content").value(source.get("content")))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources[0].updatedAt").value(source.get("updatedAt")))
                .andExpect(jsonPath("$.items[0].response.knowledgeSources[0].retrievedAt").value(source.get("retrievedAt")))
                .andExpect(jsonPath("$.items[0].response.internalDiagnostic").doesNotExist())
                .andExpect(jsonPath("$.nextOffset").isEmpty())
                .andReturn().getResponse().getContentAsString();
        assertThat(publicHistory).doesNotContain(ownerToken, oldOwnerToken, "ownerToken", "fingerprint", "inputJson", "resultJson", "checkpointJson", "Checkpoint secret", "Internal checkpoint", "Private diagnostic");
        mvc.perform(get(publicEndpoint + "/{id}", UUID.randomUUID()).cookie(owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(publicEndpoint).param("offset", "-1").cookie(owner)).andExpect(status().isBadRequest());

        mvc.perform(options(endpoint + "/conversations/{id}/latest", conversation).cookie(owner)
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET")
                        .header("Access-Control-Request-Headers", HEADER))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist("Access-Control-Allow-Headers"));
    }

    private void denied(String endpoint, UUID requestId, UUID conversation, String claim, String finish,
                        Cookie cookie, String token, int status, String code) throws Exception {
        List<MockHttpServletRequestBuilder> requests = List.of(
                post(endpoint + "/{id}/claim", requestId).content(claim),
                put(endpoint + "/{id}/result", requestId).content(finish),
                put(endpoint + "/{id}/checkpoint", requestId).content(json.writeValueAsString(Map.of(
                        "ownerToken", UUID.randomUUID(), "expectedVersion", 0, "checkpointJson", "{}"))),
                post(endpoint + "/{id}/resume", requestId).content(json.writeValueAsString(Map.of("conversationId", conversation))),
                get(endpoint + "/conversations/{id}/latest", conversation),
                get(endpoint + "/conversations/{conversation}/{request}", conversation, requestId));
        for (var request : requests) {
            request.contentType(MediaType.APPLICATION_JSON).header("X-Requested-With", "XMLHttpRequest");
            if (cookie != null) request.cookie(cookie);
            if (token != null) request.header(HEADER, token);
            String body = mvc.perform(request).andExpect(status().is(status))
                    .andExpect(jsonPath("$.code").value(code))
                    .andExpect(jsonPath("$.ownerToken").doesNotExist())
                    .andExpect(jsonPath("$.run").doesNotExist())
                    .andReturn().getResponse().getContentAsString();
            assertThat(body).doesNotContain(TOKEN, "Private request", "Private result", "ownerToken", "inputJson", "resultJson");
        }
    }

    private Cookie register(String username) throws Exception {
        Cookie cookie = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", username, "password", "test-password-123"))))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("TEACHING_SESSION");
        assertThat(cookie).isNotNull();
        return cookie;
    }
}
