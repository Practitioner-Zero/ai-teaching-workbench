package com.example.teachingworkbench.agent.api;

import jakarta.servlet.http.Cookie;
import com.example.teachingworkbench.agent.application.AgentWorkerRequestExecutor;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.auth.enabled=true",
        "app.agent.service-token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "spring.datasource.url=jdbc:h2:mem:agent_worker_authorization;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AgentWorkerDispatchAuthorizationIntegrationTest {
    private static final String SERVICE_HEADER = "X-Agent-Service-Token";
    private static final String SERVICE_TOKEN = "a".repeat(64);
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired AgentWorkerRequestExecutor workerRequests;

    @Test
    void dispatchIsIdempotentScopedAndRevokedWhenOriginalSessionLogsOut() throws Exception {
        Cookie owner = register("dispatch-owner");
        String bootstrap = """
                {"teacherExternalId":"%s","timezone":"Asia/Shanghai","weekStartsOn":1,
                 "students":[{"displayName":"Worker test student"}],"subjects":[{"name":"Worker test subject"}],
                 "compensationRule":{"effectiveFrom":"2026-08-01","monthlyBaseSalaryFen":500000,
                 "monthlyObligationMinutes":60,"bottomSalaryStrategy":"FULL","shortfallDeductionPerHourFen":0,
                 "durationBasis":"ACTUAL","thresholdStrategy":"SPLIT_BY_MINUTE","headcountBasis":"ACTUAL_ATTENDANCE",
                 "oneToOneHourlyRateFen":12000,"groupRateBands":[],"outcomePolicies":[]}}
                """.formatted(UUID.randomUUID());
        String workspace = json.readTree(mvc.perform(post("/api/workspaces/bootstrap").cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON).content(bootstrap))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                .path("workspace").path("id").asText();
        UUID requestId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        String input = json.writeValueAsString(Map.of("workspaceId", workspace, "requestId", requestId,
                "conversationId", conversationId, "message", "请查询本周课程"));
        String createBody = json.writeValueAsString(Map.of("workspaceId", workspace, "requestId", requestId,
                "conversationId", conversationId, "inputJson", input));

        mvc.perform(post("/api/agent/worker-dispatches").cookie(owner).header("X-Requested-With", "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON).content(createBody))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("AGENT_SERVICE_FORBIDDEN"));

        String created = mvc.perform(post("/api/agent/worker-dispatches").cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(SERVICE_HEADER, SERVICE_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(createBody))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("QUEUED"))
                .andReturn().getResponse().getContentAsString();
        String dispatchId = json.readTree(created).path("dispatchId").asText();
        String repeated = mvc.perform(post("/api/agent/worker-dispatches").cookie(owner)
                        .header("X-Requested-With", "XMLHttpRequest").header(SERVICE_HEADER, SERVICE_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(createBody))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(repeated).path("dispatchId").asText()).isEqualTo(dispatchId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_worker_dispatch WHERE dispatch_id = ?", Integer.class, UUID.fromString(dispatchId))).isEqualTo(1);

        mvc.perform(post("/api/agent/worker-dispatches/{id}/claim", dispatchId))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("AGENT_SERVICE_FORBIDDEN"));
        String claimed = mvc.perform(post("/api/agent/worker-dispatches/{id}/claim", dispatchId)
                        .header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.dispatch.status").value("RUNNING"))
                .andReturn().getResponse().getContentAsString();
        String grant = json.readTree(claimed).path("grantToken").asText();
        String lease = json.readTree(claimed).path("leaseToken").asText();
        assertThat(grant).isNotBlank();
        UUID dispatchUuid = UUID.fromString(dispatchId);

        String workspacePath = "/api/workspaces/" + workspace + "/bootstrap";
        mvc.perform(get(workspacePath).header("X-Agent-Dispatch-Id", dispatchId)
                        .header("X-Agent-Dispatch-Grant", grant).header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isOk());
        mvc.perform(get("/api/workspaces/{workspace}/agent/runs/conversations/{conversation}/latest", workspace, conversationId)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", grant).header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isOk());
        String runClaim = mvc.perform(post("/api/workspaces/{workspace}/agent/runs/{request}/claim", workspace, requestId)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", grant).header(SERVICE_HEADER, SERVICE_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of(
                                "conversationId", conversationId, "fingerprint", "b".repeat(64), "inputJson", input))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String runOwner = json.readTree(runClaim).path("ownerToken").asText();
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var renewalStarted = new CountDownLatch(1);
        String renewed;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var guarded = executor.submit(() -> {
                workerRequests.execute(dispatchUuid, grant, UUID.fromString(workspace), "GET", workspacePath, user -> {
                    entered.countDown();
                    if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("Test fence timed out");
                    return 200;
                });
                return null;
            });
            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
            var renewal = executor.submit(() -> {
                renewalStarted.countDown();
                return mvc.perform(post("/api/agent/worker-dispatches/{id}/renew", dispatchId)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("leaseToken", lease))))
                        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            });
            try {
                assertThat(renewalStarted.await(5, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> renewal.get(200, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            } finally {
                release.countDown();
            }
            guarded.get(5, TimeUnit.SECONDS);
            renewed = renewal.get(5, TimeUnit.SECONDS);
        }
        /* The renewed grant must fence every old request, including checkpoint and result writes. */
        String newLease = json.readTree(renewed).path("leaseToken").asText();
        String newGrant = json.readTree(renewed).path("grantToken").asText();
        UUID candidateId = UUID.randomUUID();
        mvc.perform(get("/api/workspaces/{workspace}/agent/candidates/{candidate}/status", workspace, candidateId)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", newGrant)
                        .header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("AGENT_CANDIDATE_NOT_FOUND"));
        mvc.perform(post("/api/workspaces/{workspace}/agent/catalog-mutation-candidates/{candidate}/execute", workspace, candidateId)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", newGrant)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isForbidden());
        for (String operation : new String[]{"checkpoint", "result"}) {
            mvc.perform(put("/api/workspaces/{workspace}/agent/runs/{request}/{operation}", workspace, requestId, operation)
                            .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", grant)
                            .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isForbidden());
        }
        // A handled downstream error must roll back writes as well as thrown exceptions.
        workerRequests.execute(dispatchUuid, newGrant, UUID.fromString(workspace), "GET", workspacePath, user -> {
            jdbc.update("UPDATE agent_worker_dispatch SET status = ? WHERE dispatch_id = ?", "FAILED", dispatchUuid);
            return 422;
        });
        assertThat(jdbc.queryForObject("SELECT status FROM agent_worker_dispatch WHERE dispatch_id = ?", String.class, dispatchUuid))
                .isEqualTo("RUNNING");
        assertThat(newLease).isNotEqualTo(lease);
        assertThat(newGrant).isNotEqualTo(grant);
        mvc.perform(post("/api/agent/worker-dispatches/{id}/finish", dispatchId)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("leaseToken", lease, "status", "COMPLETED"))))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/workspaces/{workspace}/agent/lesson-candidates/execute", workspace)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", newGrant)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isForbidden());

        Cookie other = register("dispatch-other");
        String otherWorkspace = json.readTree(mvc.perform(post("/api/workspaces/bootstrap").cookie(other)
                        .header("X-Requested-With", "XMLHttpRequest").header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON).content(bootstrap
                                .replaceFirst("\"teacherExternalId\":\"[^\"]+\"",
                                        "\"teacherExternalId\":\"" + UUID.randomUUID() + "\"")
                                .replace("Worker test", "Other test")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                .path("workspace").path("id").asText();
        mvc.perform(get("/api/workspaces/{workspace}/bootstrap", otherWorkspace)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", newGrant)
                        .header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("AGENT_DISPATCH_FORBIDDEN"));
        mvc.perform(post("/api/agent/worker-dispatches/{id}/finish", dispatchId)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("leaseToken", newLease, "status", "COMPLETED"))))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/workspaces/{workspace}/agent/runs/{request}/result", workspace, requestId)
                        .header("X-Agent-Dispatch-Id", dispatchId).header("X-Agent-Dispatch-Grant", newGrant)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("ownerToken", runOwner, "state", "COMPLETED",
                                "resultJson", "{\"version\":1,\"response\":{}}"))))
                .andExpect(status().isOk());
        mvc.perform(post("/api/agent/worker-dispatches/{id}/finish", dispatchId)
                        .header(SERVICE_HEADER, SERVICE_TOKEN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("leaseToken", newLease, "status", "COMPLETED"))))
                .andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT status FROM agent_worker_dispatch WHERE dispatch_id = ?", String.class, dispatchUuid))
                .isEqualTo("COMPLETED");

        mvc.perform(post("/api/auth/logout").cookie(owner).header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isNoContent());
        mvc.perform(get(workspacePath).header("X-Agent-Dispatch-Id", dispatchId)
                        .header("X-Agent-Dispatch-Grant", newGrant).header(SERVICE_HEADER, SERVICE_TOKEN))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("AGENT_DISPATCH_FORBIDDEN"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM user_session WHERE token_hash = ?", Integer.class,
                java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256")
                        .digest(owner.getValue().getBytes(java.nio.charset.StandardCharsets.UTF_8))))).isZero();
    }

    private Cookie register(String username) throws Exception {
        Cookie cookie = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", username, "password", "test-password-123"))))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("TEACHING_SESSION");
        assertThat(cookie).isNotNull();
        return cookie;
    }
}
