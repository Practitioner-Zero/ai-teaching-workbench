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
import tools.jackson.databind.ObjectMapper;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.auth.enabled=true",
        "spring.datasource.url=jdbc:h2:mem:candidate_status;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AgentCandidateStatusIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @Test
    void browserReadsAuthorizedStatusWithoutExecutingOrLeakingPayloads() throws Exception {
        Cookie owner = register("candidate-owner");
        String workspace = createWorkspace(owner);
        Cookie other = register("candidate-other");
        Map<String, String> kinds = Map.of(
                "CREATE_LESSON", "LESSON", "CONFIRM_LESSON", "CONFIRMATION",
                "CREATE_RECURRING_SCHEDULE", "RECURRING", "KNOWLEDGE_RULE_CREATE", "KNOWLEDGE_RULE",
                "CATALOG_CREATE_STUDENT", "CATALOG", "CATALOG_UPDATE_STUDENT", "CATALOG",
                "CATALOG_CREATE_SUBJECT", "CATALOG", "CATALOG_UPDATE_SUBJECT", "CATALOG",
                "LESSON_MUTATION_UPDATE", "LESSON_MUTATION", "LESSON_MUTATION_CANCEL", "LESSON_MUTATION");
        UUID last = null;
        for (var kind : kinds.entrySet()) {
            for (String state : new String[]{"READY_FOR_CONFIRMATION", "EXECUTING", "EXECUTED"}) {
                for (boolean past : new boolean[]{false, true}) {
                    UUID id = UUID.randomUUID();
                    last = id;
                    jdbc.update("""
                            INSERT INTO agent_command_candidate
                            (id, workspace_id, command_type, status, idempotency_key, command_payload, preview_payload, expires_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """, id, UUID.fromString(workspace), kind.getKey(), state, "private-" + id,
                            "private-command", "private-preview", OffsetDateTime.now().plusDays(past ? -1 : 1));
                    var before = jdbc.queryForMap("SELECT * FROM agent_command_candidate WHERE id=?", id);
                    String response = mvc.perform(get(endpoint(workspace, id)).cookie(owner))
                            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id.toString()))
                            .andExpect(jsonPath("$.kind").value(kind.getValue()))
                            .andExpect(jsonPath("$.status").value(past && state.equals("READY_FOR_CONFIRMATION") ? "EXPIRED" : state))
                            .andReturn().getResponse().getContentAsString();
                    assertThat(json.readTree(response).size()).isEqualTo(4);
                    assertThat(response).doesNotContain("private-", "payload", "idempotency");
                    assertThat(jdbc.queryForMap("SELECT * FROM agent_command_candidate WHERE id=?", id)).isEqualTo(before);
                }
            }
        }
        mvc.perform(get(endpoint(workspace, last))).andExpect(status().isUnauthorized());
        mvc.perform(get(endpoint(workspace, last)).cookie(other)).andExpect(status().isForbidden());
        mvc.perform(get(endpoint(workspace, UUID.randomUUID())).cookie(owner)).andExpect(status().isNotFound());
        mvc.perform(get(endpoint(UUID.randomUUID().toString(), last)).cookie(owner)).andExpect(status().isNotFound());
    }

    @Test
    void createdStudentReceiptSurvivesReplayWithAnExistingNamesake() throws Exception {
        Cookie owner = register("candidate-student-owner");
        Cookie other = register("candidate-student-other");
        String workspace = createWorkspace(owner);
        String catalog = "/api/workspaces/" + workspace + "/agent/catalog-mutation-candidates";
        String body = json.writeValueAsString(Map.of("command", Map.of("type", "CREATE_STUDENT",
                "displayName", "Test student", "disambiguationNote", "new entry"),
                "sourceMessage", "Test scheduling dependency", "idempotencyKey", UUID.randomUUID().toString()));
        var candidate = json.readTree(mvc.perform(post(catalog).cookie(owner).header("X-Requested-With", "XMLHttpRequest")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        UUID candidateId = UUID.fromString(candidate.path("id").asText());
        mvc.perform(get(endpoint(workspace, candidateId)).cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.createdStudentId").doesNotExist());
        String execute = catalog + "/" + candidateId + "/execute";
        var first = json.readTree(mvc.perform(post(execute).cookie(owner).header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("EXECUTED"))
                .andReturn().getResponse().getContentAsString());
        UUID studentId = UUID.fromString(first.path("executedEntityId").asText());
        mvc.perform(post(execute).cookie(owner).header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.executedEntityId").value(studentId.toString()));
        mvc.perform(get(endpoint(workspace, candidateId)).cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.createdStudentId").value(studentId.toString()));
        mvc.perform(get(endpoint(workspace, candidateId)).cookie(other)).andExpect(status().isForbidden());
        var bootstrap = json.readTree(mvc.perform(get("/api/workspaces/" + workspace + "/bootstrap").cookie(owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(bootstrap.path("students").size()).isEqualTo(2);
        assertThat(bootstrap.path("students").findValues("id")).anyMatch(id -> studentId.toString().equals(id.asText()));
    }

    private String createWorkspace(Cookie owner) throws Exception {
        String body = """
                {"teacherExternalId":"%s","timezone":"Asia/Shanghai","weekStartsOn":1,
                 "students":[{"displayName":"Test student"}],"subjects":[{"name":"Test subject"}],
                 "compensationRule":{"effectiveFrom":"2026-08-01","monthlyBaseSalaryFen":500000,
                  "monthlyObligationMinutes":60,"bottomSalaryStrategy":"FULL","shortfallDeductionPerHourFen":0,
                  "durationBasis":"ACTUAL","thresholdStrategy":"SPLIT_BY_MINUTE","headcountBasis":"ACTUAL_ATTENDANCE",
                  "oneToOneHourlyRateFen":12000,"groupRateBands":[],"outcomePolicies":[]}}
                """.formatted(UUID.randomUUID());
        return json.readTree(mvc.perform(post("/api/workspaces/bootstrap").cookie(owner)
                .header("X-Requested-With", "XMLHttpRequest").header("Idempotency-Key", UUID.randomUUID())
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).path("workspace").path("id").asText();
    }

    private String endpoint(String workspace, UUID candidate) {
        return "/api/workspaces/" + workspace + "/agent/candidates/" + candidate + "/status";
    }

    private Cookie register(String username) throws Exception {
        Cookie cookie = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("username", username, "password", "test-password-123"))))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("TEACHING_SESSION");
        assertThat(cookie).isNotNull();
        return cookie;
    }
}
