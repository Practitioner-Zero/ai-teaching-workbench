package com.example.teachingworkbench.auth.api;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.auth.enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AuthIntegrationTest {
    @Autowired MockMvc mockMvc;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void cleanDatabase() {
        jdbc.update("DELETE FROM user_session");
        jdbc.update("DELETE FROM teacher_workspace");
        jdbc.update("DELETE FROM app_user");
    }

    @Test
    void firstRegistrationClaimsExistingWorkspaceAndProtectsIt() throws Exception {
        UUID workspaceId = UUID.randomUUID();
        jdbc.update("INSERT INTO teacher_workspace (id, teacher_external_id, timezone, week_starts_on) VALUES (?, ?, ?, ?)",
                workspaceId, UUID.randomUUID().toString(), "Asia/Shanghai", 1);

        var registration = mockMvc.perform(post("/api/auth/register")
                        .header("X-Requested-With", "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"teacher\",\"password\":\"password123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.username").value("teacher"))
                .andExpect(jsonPath("$.workspaces[0].id").value(workspaceId.toString()))
                .andExpect(header().string("Set-Cookie", org.hamcrest.Matchers.containsString("HttpOnly")))
                .andReturn();

        mockMvc.perform(get("/api/workspaces/{workspaceId}/bootstrap", workspaceId))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mockMvc.perform(get("/api/workspaces/{workspaceId}/bootstrap", workspaceId)
                        .cookie(registration.getResponse().getCookie("TEACHING_SESSION")))
                .andExpect(status().isNotFound());

        var secondRegistration = mockMvc.perform(post("/api/auth/register")
                        .header("X-Requested-With", "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"other-teacher\",\"password\":\"password123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workspaces.length()").value(0))
                .andReturn();
        mockMvc.perform(get("/api/workspaces/{workspaceId}/bootstrap", workspaceId)
                        .cookie(secondRegistration.getResponse().getCookie("TEACHING_SESSION")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("WORKSPACE_FORBIDDEN"));
    }
}
