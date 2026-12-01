package com.example.teachingworkbench.workspace.api;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.agent.service-token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkbenchFlowIntegrationTest {
    @Autowired
    MockMvc mockMvc;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    com.example.teachingworkbench.agent.persistence.AgentMemoryMapper agentMemory;
    private final UUID approvalUserId = UUID.randomUUID();
    @Autowired org.springframework.web.context.WebApplicationContext context;

    @BeforeEach
    void cleanDatabase() {
        var user = new com.example.teachingworkbench.auth.persistence.AppUserEntity(approvalUserId, "approval-fixture", "test-only", "ACTIVE");
        mockMvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBeansOfType(jakarta.servlet.Filter.class).values().toArray(jakarta.servlet.Filter[]::new))
                .defaultRequest(get("/").requestAttr(com.example.teachingworkbench.auth.config.AuthenticationFilter.USER_ATTRIBUTE, user)).build();
        jdbc.update("DELETE FROM agent_run");
        jdbc.update("DELETE FROM agent_conversation_turn");
        jdbc.update("DELETE FROM agent_conversation_memory");
        jdbc.update("DELETE FROM agent_preference_memory");
        jdbc.update("DELETE FROM agent_candidate_approval");
        jdbc.update("DELETE FROM agent_command_candidate");
        jdbc.update("DELETE FROM work_hour_recalculation");
        jdbc.update("DELETE FROM accounting_adjustment");
        jdbc.update("DELETE FROM performance_pay_entry");
        jdbc.update("DELETE FROM work_hour_record");
        jdbc.update("DELETE FROM lesson_confirmation_attendee");
        jdbc.update("DELETE FROM lesson_confirmation");
        jdbc.update("DELETE FROM lesson_group_member");
        jdbc.update("DELETE FROM lesson_group");
        jdbc.update("DELETE FROM lesson_participant");
        jdbc.update("DELETE FROM lesson_session");
        jdbc.update("DELETE FROM salary_month");
        jdbc.update("DELETE FROM outcome_policy");
        jdbc.update("DELETE FROM group_rate_band");
        jdbc.update("DELETE FROM compensation_rule_version");
        jdbc.update("DELETE FROM saved_group_member");
        jdbc.update("DELETE FROM saved_group");
        jdbc.update("DELETE FROM recurring_schedule_participant");
        jdbc.update("DELETE FROM recurring_schedule");
        jdbc.update("DELETE FROM student");
        jdbc.update("DELETE FROM subject");
        jdbc.update("DELETE FROM teacher_workspace");
        jdbc.update("DELETE FROM user_session");
        jdbc.update("DELETE FROM app_user");
        jdbc.update("INSERT INTO app_user(id, username, password_hash, status) VALUES (?, ?, ?, ?)", approvalUserId, "approval-fixture", "test-only", "ACTIVE");
    }

    @Test
    void createsQueriesConfirmsAndSummarizesOneToOneLesson() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));
        OffsetDateTime start = OffsetDateTime.of(2026, 8, 12, 9, 0, 0, 0, ZoneOffset.ofHours(8));

        JsonNode lesson = createLesson(fixture, "lesson-one", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), start, 90);

        mockMvc.perform(get("/api/workspaces/{workspaceId}/lessons", fixture.workspaceId())
                        .queryParam("from", "2026-08-12T00:00:00+08:00")
                        .queryParam("to", "2026-08-13T00:00:00+08:00"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(lesson.get("id").asText()));

        String confirmationBody = """
                {
                  "expectedVersion": 0,
                  "outcomeCode": "COMPLETED",
                  "actualStartAt": "2026-08-12T09:02:00+08:00",
                  "actualDurationMinutes": 90,
                  "actualAttendeeStudentIds": ["%s"],
                  "teacherConfirmedHeadcount": 1,
                  "note": "正常完成"
                }
                """.formatted(fixture.studentIds().getFirst());
        String response = mockMvc.perform(post(
                                "/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                                fixture.workspaceId(), lesson.get("id").asText())
                        .header("Idempotency-Key", "confirm-one")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmationBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workHourRecord.obligationMinutes").value(60))
                .andExpect(jsonPath("$.workHourRecord.performanceMinutes").value(30))
                .andExpect(jsonPath("$.performancePay.calculationStatus").value("CALCULATED"))
                .andExpect(jsonPath("$.performancePay.amountFen").value(6_000))
                .andExpect(jsonPath("$.monthSummary.performancePayFen").value(6_000))
                .andReturn().getResponse().getContentAsString();

        mockMvc.perform(post(
                                "/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                                fixture.workspaceId(), lesson.get("id").asText())
                        .header("Idempotency-Key", "confirm-one")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmationBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmation.id")
                        .value(objectMapper.readTree(response).path("confirmation").path("id").asText()));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/salary-months/{month}",
                        fixture.workspaceId(), "2026-08"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.confirmedEffectiveMinutes").value(90))
                .andExpect(jsonPath("$.details.length()").value(1));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/dashboard", fixture.workspaceId())
                        .queryParam("date", "2026-08-12"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.todaySummary.confirmedLessonCount").value(1))
                .andExpect(jsonPath("$.todaySummary.actualTeachingMinutes").value(90));
    }

    @Test
    void batchConfirmationPreviewsWithoutWritingAndThenConfirmsAllLessons() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode first = createLesson(fixture, "batch-first", "ONE_TO_ONE", List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 14, 9, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        JsonNode second = createLesson(fixture, "batch-second", "ONE_TO_ONE", List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 14, 10, 30, 0, 0, ZoneOffset.ofHours(8)), 60);
        String body = """
                {"items":[
                  {"lessonId":"%s","command":{"expectedVersion":0,"outcomeCode":"COMPLETED","actualDurationMinutes":60,"actualAttendeeStudentIds":["%s"],"teacherConfirmedHeadcount":1}},
                  {"lessonId":"%s","command":{"expectedVersion":0,"outcomeCode":"COMPLETED","actualDurationMinutes":60,"actualAttendeeStudentIds":["%s"],"teacherConfirmedHeadcount":1}}
                ]}
                """.formatted(first.path("id").asText(), fixture.studentIds().getFirst(), second.path("id").asText(), fixture.studentIds().getFirst());

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/batch-confirmation/preview", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].preview.obligationMinutes").value(60))
                .andExpect(jsonPath("$.items[1].preview.performanceMinutes").value(60));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isZero();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/batch-confirmation", fixture.workspaceId())
                        .header("Idempotency-Key", "batch-confirmation-test")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmations.length()").value(2))
                .andExpect(jsonPath("$.confirmations[0].workHourRecord.obligationMinutes").value(60))
                .andExpect(jsonPath("$.confirmations[1].workHourRecord.performanceMinutes").value(60));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isEqualTo(2);
    }

    @Test
    void batchConfirmationRejectsStaleItemWithoutWritingAnyLesson() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode first = createLesson(fixture, "batch-stale-first", "ONE_TO_ONE", List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 15, 9, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        JsonNode second = createLesson(fixture, "batch-stale-second", "ONE_TO_ONE", List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 15, 10, 30, 0, 0, ZoneOffset.ofHours(8)), 60);
        String body = """
                {"items":[
                  {"lessonId":"%s","command":{"expectedVersion":0,"outcomeCode":"COMPLETED","actualDurationMinutes":60,"actualAttendeeStudentIds":["%s"],"teacherConfirmedHeadcount":1}},
                  {"lessonId":"%s","command":{"expectedVersion":99,"outcomeCode":"COMPLETED","actualDurationMinutes":60,"actualAttendeeStudentIds":["%s"],"teacherConfirmedHeadcount":1}}
                ]}
                """.formatted(first.path("id").asText(), fixture.studentIds().getFirst(), second.path("id").asText(), fixture.studentIds().getFirst());

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/batch-confirmation", fixture.workspaceId())
                        .header("Idempotency-Key", "batch-stale-test")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_VERSION_CONFLICT"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session WHERE status = 'SCHEDULED'", Integer.class)).isEqualTo(2);
    }

    @Test
    void salaryMonthBeforeFirstRuleReturnsExplicitMissingRuleError() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/salary-months/{month}",
                        fixture.workspaceId(), "2026-07"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("COMPENSATION_RULE_NOT_FOUND"))
                .andExpect(jsonPath("$.message").value("该日期尚未建立有效的薪资规则"))
                .andExpect(jsonPath("$.details.date").value("2026-07-01"));
    }

    @Test
    void baseSalaryCanBeConfirmedWithVersionAndAdjustmentReason() throws Exception {
        Fixture fixture = bootstrap(600, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "salary-confirm-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 13, 10, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), lesson.get("id").asText())
                        .header("Idempotency-Key", "salary-confirm-confirmation")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(),
                                "2026-08-13T10:00:00+08:00", 60, 1)))
                .andExpect(status().isOk());

        String monthResponse = mockMvc.perform(get("/api/workspaces/{workspaceId}/salary-months/{month}",
                        fixture.workspaceId(), "2026-08"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.baseSalaryStatus").value("PENDING_CONFIRMATION"))
                .andReturn().getResponse().getContentAsString();
        long version = objectMapper.readTree(monthResponse).path("summary").path("version").asLong();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/salary-months/{month}/base-salary-confirmation",
                        fixture.workspaceId(), "2026-08")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"confirmedBaseSalaryFen\":480000,\"expectedVersion\":" + version + "}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BASE_SALARY_ADJUSTMENT_REASON_REQUIRED"));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/salary-months/{month}/base-salary-confirmation",
                        fixture.workspaceId(), "2026-08")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"confirmedBaseSalaryFen\":480000,\"expectedVersion\":" + version + ",\"note\":\"机构确认按实际出勤结算\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.baseSalaryStatus").value("CONFIRMED"))
                .andExpect(jsonPath("$.summary.confirmedBaseSalaryFen").value(480000))
                .andExpect(jsonPath("$.summary.version").value(version + 1));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/salary-months/{month}/base-salary-confirmation",
                        fixture.workspaceId(), "2026-08")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"confirmedBaseSalaryFen\":480000,\"expectedVersion\":" + version + ",\"note\":\"重复请求\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("BASE_SALARY_STATUS_CHANGED"));

        JsonNode laterLesson = createLesson(fixture, "salary-confirm-later-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 13, 12, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), laterLesson.get("id").asText())
                        .header("Idempotency-Key", "salary-confirm-later-confirmation")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(),
                                "2026-08-13T12:00:00+08:00", 60, 1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.monthSummary.baseSalaryStatus").value("PENDING_CONFIRMATION"))
                .andExpect(jsonPath("$.monthSummary.confirmedBaseSalaryFen").doesNotExist());
    }

    @Test
    void performancePayAdjustmentKeepsOriginalEntryAndUpdatesMonthlyTotal() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "pay-adjust-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 14, 10, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        String confirmed = mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), lesson.get("id").asText())
                        .header("Idempotency-Key", "pay-adjust-confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(),
                                "2026-08-14T10:00:00+08:00", 60, 1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.performancePay.amountFen").value(12_000))
                .andReturn().getResponse().getContentAsString();
        JsonNode confirmation = objectMapper.readTree(confirmed);
        String payId = confirmation.path("performancePay").path("id").asText();
        long monthVersion = confirmation.path("monthSummary").path("version").asLong();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/salary-months/{month}/performance-pay-adjustment",
                        fixture.workspaceId(), "2026-08")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performancePayId\":\"" + payId + "\",\"expectedSalaryMonthVersion\":" + monthVersion + ",\"adjustedAmountFen\":15000,\"reason\":\"机构确认特殊课酬\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.performancePayFen").value(15_000))
                .andExpect(jsonPath("$.details[0].performancePay.amountFen").value(15_000))
                .andExpect(jsonPath("$.summary.baseSalaryStatus").value("PENDING_CONFIRMATION"));

        assertThat(jdbc.queryForObject("SELECT amount_fen FROM performance_pay_entry WHERE id = ?", Long.class, UUID.fromString(payId)))
                .isEqualTo(12_000L);
        assertThat(jdbc.queryForObject("SELECT amount_delta_fen FROM accounting_adjustment WHERE target_id = ?", Long.class, UUID.fromString(payId)))
                .isEqualTo(3_000L);
    }

    @Test
    void workHourAdjustmentReallocatesLaterLessonAcrossObligationThreshold() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode first = createLesson(fixture, "minute-adjust-first", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 15, 9, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        JsonNode second = createLesson(fixture, "minute-adjust-second", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.of(2026, 8, 15, 11, 0, 0, 0, ZoneOffset.ofHours(8)), 60);
        String firstConfirmation = mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), first.path("id").asText())
                        .header("Idempotency-Key", "minute-adjust-first-confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(), "2026-08-15T09:00:00+08:00", 60, 1)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), second.path("id").asText())
                        .header("Idempotency-Key", "minute-adjust-second-confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(), "2026-08-15T11:00:00+08:00", 60, 1)))
                .andExpect(status().isOk());
        JsonNode confirmation = objectMapper.readTree(firstConfirmation);
        String workHourId = confirmation.path("workHourRecord").path("id").asText();
        String monthResponse = mockMvc.perform(get("/api/workspaces/{workspaceId}/salary-months/{month}", fixture.workspaceId(), "2026-08"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long version = objectMapper.readTree(monthResponse).path("summary").path("version").asLong();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/salary-months/{month}/work-hour-adjustment",
                        fixture.workspaceId(), "2026-08")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workHourRecordId\":\"" + workHourId + "\",\"expectedSalaryMonthVersion\":" + version
                                + ",\"adjustedCountedMinutes\":30,\"reason\":\"首节实际提前结束\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.confirmedEffectiveMinutes").value(90))
                .andExpect(jsonPath("$.summary.obligationMinutes").value(60))
                .andExpect(jsonPath("$.summary.performanceMinutes").value(30))
                .andExpect(jsonPath("$.summary.performancePayFen").value(6_000));

        assertThat(jdbc.queryForObject("SELECT counted_minutes FROM work_hour_record WHERE id = ?", Integer.class,
                UUID.fromString(workHourId))).isEqualTo(60);
        assertThat(jdbc.queryForObject("SELECT effective_counted_minutes FROM work_hour_recalculation WHERE work_hour_record_id = ?",
                Integer.class, UUID.fromString(workHourId))).isEqualTo(30);
        assertThat(jdbc.queryForObject("SELECT minute_delta FROM accounting_adjustment WHERE target_id = ?", Integer.class,
                UUID.fromString(workHourId))).isEqualTo(-30);
    }

    @Test
    void agentLessonCandidateDoesNotCreateLessonUntilTeacherExecutesIt() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String candidateRequest = """
                {
                  "command": {
                    "subjectId": "%s",
                    "lessonType": "ONE_TO_ONE",
                    "participantIds": ["%s"],
                    "plannedStartAt": "2026-08-20T19:00:00+08:00",
                    "plannedDurationMinutes": 90
                  },
                  "sourceMessage": "下周四晚上七点给学生排数学一对一",
                  "idempotencyKey": "agent-request-test-001"
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().getFirst());
        String candidateResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-candidates", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(candidateRequest))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("READY_FOR_CONFIRMATION"))
                .andExpect(jsonPath("$.preview.plannedDurationMinutes").value(90))
                .andReturn().getResponse().getContentAsString();
        String candidateId = objectMapper.readTree(candidateResponse).path("id").asText();
        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-candidates", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(candidateRequest))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(candidateId));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_candidate_approval", Integer.class)).isZero();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.executedLesson.plannedDurationMinutes").value(90));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT approved_by FROM agent_candidate_approval WHERE candidate_id=?", UUID.class, UUID.fromString(candidateId))).isEqualTo(approvalUserId);

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_candidate_approval", Integer.class)).isEqualTo(1);

        jdbc.update("UPDATE agent_command_candidate SET command_payload = command_payload || ' ' WHERE id = ?", UUID.fromString(candidateId));
        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("AGENT_APPROVAL_CHANGED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(1);
    }

    @Test
    void agentLessonMutationCandidateDoesNotUpdateLessonUntilTeacherExecutesIt() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "agent-mutation-update-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), OffsetDateTime.parse("2026-08-20T19:00:00+08:00"), 60);
        String candidateResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-mutation-candidates",
                        fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateLessonMutationCandidateRequest(fixture, lesson.path("id").asText(), 0,
                                "2026-08-20T20:00:00+08:00", "agent-mutation-update-001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("READY_FOR_CONFIRMATION"))
                .andExpect(jsonPath("$.preview.type").value("UPDATE"))
                .andExpect(jsonPath("$.preview.after.plannedStartAt").value("2026-08-20T12:00:00Z"))
                .andReturn().getResponse().getContentAsString();
        String candidateId = objectMapper.readTree(candidateResponse).path("id").asText();

        assertThat(jdbc.queryForObject("SELECT version FROM lesson_session WHERE id = ?", Long.class,
                UUID.fromString(lesson.path("id").asText()))).isZero();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-mutation-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.executedLesson.plannedStartAt").value("2026-08-20T12:00:00Z"))
                .andExpect(jsonPath("$.executedLesson.version").value(1));
    }

    @Test
    void staleAgentLessonMutationCandidateCannotCancelUpdatedLesson() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "agent-mutation-cancel-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), OffsetDateTime.parse("2026-08-20T19:00:00+08:00"), 60);
        String candidateResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-mutation-candidates",
                        fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(cancelLessonMutationCandidateRequest(lesson.path("id").asText(), 0,
                                "学生临时请假", "agent-mutation-cancel-001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("READY_FOR_CONFIRMATION"))
                .andExpect(jsonPath("$.preview.type").value("CANCEL"))
                .andReturn().getResponse().getContentAsString();
        UUID candidateId = UUID.fromString(objectMapper.readTree(candidateResponse).path("id").asText());

        String update = """
                {
                  "expectedVersion": 0,
                  "subjectId": "%s",
                  "lessonType": "ONE_TO_ONE",
                  "participantIds": ["%s"],
                  "plannedStartAt": "2026-08-20T21:00:00+08:00",
                  "plannedDurationMinutes": 60
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().getFirst());
        mockMvc.perform(patch("/api/workspaces/{workspaceId}/lessons/{lessonId}", fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-mutation-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_VERSION_CONFLICT"));
          assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM agent_candidate_approval WHERE candidate_id=?", Integer.class, candidateId)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM lesson_session WHERE id = ?", String.class,
                UUID.fromString(lesson.path("id").asText()))).isEqualTo("SCHEDULED");
        assertThat(jdbc.queryForObject("SELECT status FROM agent_command_candidate WHERE id = ?", String.class, candidateId))
                .isEqualTo("READY_FOR_CONFIRMATION");
    }

    @Test
    void agentConfirmationCandidateDoesNotWriteLedgerUntilTeacherExecutesIt() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "agent-confirmation-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), OffsetDateTime.parse("2026-08-20T19:00:00+08:00"), 90);
        String body = """
                {
                  "command": {
                    "expectedVersion": 0,
                    "outcomeCode": "COMPLETED",
                    "actualDurationMinutes": 90,
                    "actualAttendeeStudentIds": ["%s"],
                    "teacherConfirmedHeadcount": 1
                  },
                  "sourceMessage": "已完成数学课，学生到课90分钟",
                  "idempotencyKey": "agent-confirmation-candidate-001"
                }
                """.formatted(fixture.studentIds().getFirst());
        String candidateResponse = mockMvc.perform(post(
                        "/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("READY_FOR_CONFIRMATION"))
                .andExpect(jsonPath("$.preview.countedMinutes").value(90))
                .andExpect(jsonPath("$.preview.performanceMinutes").value(90))
                .andReturn().getResponse().getContentAsString();
        String candidateId = objectMapper.readTree(candidateResponse).path("id").asText();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isZero();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}/{candidateId}/execute",
                        fixture.workspaceId(), lesson.path("id").asText(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.executedConfirmation.workHourRecord.countedMinutes").value(90));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT status FROM lesson_session WHERE id = ?", String.class,
                UUID.fromString(lesson.path("id").asText()))).isEqualTo("CONFIRMED");
    }

    @Test
    void agentRecurringScheduleCandidateDoesNotCreateLessonsUntilTeacherExecutesIt() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String response = mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates",
                        fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringCandidateBody(fixture, "2026-08-03", "2026-08-31", "19:00", 60,
                                "agent-recurring-candidate-001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("READY_FOR_CONFIRMATION"))
                .andExpect(jsonPath("$.preview.schedule.occurrenceCount").value(5))
                .andExpect(jsonPath("$.preview.schedule.conflicts.length()").value(0))
                .andReturn().getResponse().getContentAsString();
        String candidateId = objectMapper.readTree(response).path("id").asText();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM recurring_schedule", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isZero();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"))
                .andExpect(jsonPath("$.executedSchedule.createdLessonCount").value(5));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM recurring_schedule", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(5);

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXECUTED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(5);
    }

    @Test
    void conflictedAgentRecurringScheduleCandidateCannotBeExecuted() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        createLesson(fixture, "recurring-conflict-existing", "ONE_TO_ONE", List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.parse("2026-08-03T09:00:00+08:00"), 60);
        String response = mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates",
                        fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringCandidateBody(fixture, "2026-08-03", "2026-08-03", "09:00", 60,
                                "agent-recurring-conflict-001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preview.schedule.conflicts.length()").value(1))
                .andReturn().getResponse().getContentAsString();
        String candidateId = objectMapper.readTree(response).path("id").asText();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/recurring-schedule-candidates/{candidateId}/execute",
                        fixture.workspaceId(), candidateId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("RECURRING_SCHEDULE_CONFLICT"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM recurring_schedule", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(1);
    }

    @Test
    void expiredAgentConfirmationCandidateCannotWriteLedger() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "expired-agent-confirmation-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), OffsetDateTime.parse("2026-08-20T19:00:00+08:00"), 60);
        String candidateResponse = mockMvc.perform(post(
                        "/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmationCandidateRequest(fixture.studentIds().getFirst(), 0, 60,
                                "expired-agent-confirmation-candidate")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        UUID candidateId = UUID.fromString(objectMapper.readTree(candidateResponse).path("id").asText());
        jdbc.update("UPDATE agent_command_candidate SET expires_at = DATEADD(SECOND, -1, CURRENT_TIMESTAMP) WHERE id = ?", candidateId);

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}/{candidateId}/execute",
                        fixture.workspaceId(), lesson.path("id").asText(), candidateId))
                .andExpect(status().isConflict())
                  .andExpect(jsonPath("$.code").value("AGENT_APPROVAL_CHANGED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM lesson_session WHERE id = ?", String.class,
                UUID.fromString(lesson.path("id").asText()))).isEqualTo("SCHEDULED");
    }

    @Test
    void changedLessonVersionInvalidatesAgentConfirmationCandidateWithoutWritingLedger() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "stale-agent-confirmation-lesson", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), OffsetDateTime.parse("2026-08-20T19:00:00+08:00"), 60);
        String candidateResponse = mockMvc.perform(post(
                        "/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmationCandidateRequest(fixture.studentIds().getFirst(), 0, 60,
                                "stale-agent-confirmation-candidate")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        UUID candidateId = UUID.fromString(objectMapper.readTree(candidateResponse).path("id").asText());
        String update = """
                {
                  "expectedVersion": 0,
                  "subjectId": "%s",
                  "lessonType": "ONE_TO_ONE",
                  "participantIds": ["%s"],
                  "plannedStartAt": "2026-08-20T20:00:00+08:00",
                  "plannedDurationMinutes": 60
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().getFirst());
        mockMvc.perform(patch("/api/workspaces/{workspaceId}/lessons/{lessonId}", fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/agent/lesson-confirmation-candidates/{lessonId}/{candidateId}/execute",
                        fixture.workspaceId(), lesson.path("id").asText(), candidateId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_VERSION_CONFLICT"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_confirmation", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM agent_command_candidate WHERE id = ?", String.class, candidateId))
                .isEqualTo("READY_FOR_CONFIRMATION");
    }

    @Test
    void creationAndConfirmationIdempotencyHaveExplicitBehavior() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        OffsetDateTime start = OffsetDateTime.of(2026, 8, 13, 10, 0, 0, 0, ZoneOffset.ofHours(8));

        JsonNode first = createLesson(fixture, "same-create", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), start, 60);
        JsonNode second = createLesson(fixture, "same-create", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()), start, 60);
        assertThat(second.get("id").asText()).isEqualTo(first.get("id").asText());

        String confirmation = completedConfirmation(fixture.studentIds().getFirst(),
                "2026-08-13T10:00:00+08:00", 60, 1);
        mockMvc.perform(post(
                                "/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                                fixture.workspaceId(), first.get("id").asText())
                        .header("Idempotency-Key", "confirm-first")
                        .contentType(MediaType.APPLICATION_JSON).content(confirmation))
                .andExpect(status().isOk());

        mockMvc.perform(post(
                                "/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                                fixture.workspaceId(), first.get("id").asText())
                        .header("Idempotency-Key", "confirm-other")
                        .contentType(MediaType.APPLICATION_JSON).content(confirmation))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_ALREADY_CONFIRMED"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM work_hour_record", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM performance_pay_entry", Integer.class)).isEqualTo(1);
    }

    @Test
    void groupLessonUsesActualAttendeeIdsForHeadcountAndRateBand() throws Exception {
        Fixture fixture = bootstrap(0, 12_000,
                List.of(new Band(2, 2, 18_000), new Band(3, 4, 24_000)));
        OffsetDateTime start = OffsetDateTime.of(2026, 8, 14, 18, 0, 0, 0, ZoneOffset.ofHours(8));
        JsonNode lesson = createLesson(fixture, "group-create", "GROUP",
                fixture.studentIds(), start, 60);

        String body = """
                {
                  "expectedVersion": 0,
                  "outcomeCode": "COMPLETED",
                  "actualStartAt": "2026-08-14T18:00:00+08:00",
                  "actualDurationMinutes": 60,
                  "actualAttendeeStudentIds": ["%s", "%s", "%s"],
                  "teacherConfirmedHeadcount": 3,
                  "note": "班课三人到课"
                }
                """.formatted(fixture.studentIds().get(0), fixture.studentIds().get(1),
                fixture.studentIds().get(2));

        mockMvc.perform(post(
                                "/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                                fixture.workspaceId(), lesson.get("id").asText())
                        .header("Idempotency-Key", "confirm-group")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmation.actualAttendanceHeadcount").value(3))
                .andExpect(jsonPath("$.confirmation.actualAttendeeStudentIds.length()").value(3))
                .andExpect(jsonPath("$.performancePay.billableHeadcount").value(3))
                .andExpect(jsonPath("$.performancePay.hourlyRateFen").value(24_000))
                .andExpect(jsonPath("$.performancePay.amountFen").value(24_000));
    }

    @Test
    void scheduledLessonCanBeEditedCancelledAndRejectsStaleVersion() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "editable-create", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.parse("2026-08-17T09:00:00+08:00"), 60);

        String updateBody = """
                {
                  "expectedVersion": 0,
                  "subjectId": "%s",
                  "lessonType": "GROUP",
                  "participantIds": ["%s", "%s"],
                  "plannedStartAt": "2026-08-17T10:30:00+08:00",
                  "plannedDurationMinutes": 90
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().get(0), fixture.studentIds().get(1));
        mockMvc.perform(patch("/api/workspaces/{workspaceId}/lessons/{lessonId}",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON).content(updateBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lessonType").value("GROUP"))
                .andExpect(jsonPath("$.participants.length()").value(2))
                .andExpect(jsonPath("$.plannedDurationMinutes").value(90))
                .andExpect(jsonPath("$.version").value(1));

        mockMvc.perform(patch("/api/workspaces/{workspaceId}/lessons/{lessonId}",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON).content(updateBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_VERSION_CONFLICT"));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/cancel",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedVersion":1,"reason":"教师临时调课"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"))
                .andExpect(jsonPath("$.version").value(2));
    }

    @Test
    void confirmedLessonCannotBeEditedOrCancelled() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        JsonNode lesson = createLesson(fixture, "confirmed-edit-create", "ONE_TO_ONE",
                List.of(fixture.studentIds().getFirst()),
                OffsetDateTime.parse("2026-08-18T09:00:00+08:00"), 60);
        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/confirmation",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .header("Idempotency-Key", "confirmed-edit-confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completedConfirmation(fixture.studentIds().getFirst(),
                                "2026-08-18T09:00:00+08:00", 60, 1)))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons/{lessonId}/cancel",
                        fixture.workspaceId(), lesson.path("id").asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedVersion":1,"reason":"错误操作"}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_NOT_EDITABLE"));
    }

    @Test
    void recurringSchedulePreviewsCreatesIdempotentlyAndRejectsConflicts() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String recurringBody = recurringBody(fixture, "2026-08-03", "2026-08-31", "09:00", 60);

        mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules/preview", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON).content(recurringBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.occurrenceCount").value(5))
                .andExpect(jsonPath("$.conflicts.length()").value(0));

        String firstResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules",
                        fixture.workspaceId())
                        .header("Idempotency-Key", "recurring-monday")
                        .contentType(MediaType.APPLICATION_JSON).content(recurringBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.createdLessonCount").value(5))
                .andReturn().getResponse().getContentAsString();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules", fixture.workspaceId())
                        .header("Idempotency-Key", "recurring-monday")
                        .contentType(MediaType.APPLICATION_JSON).content(recurringBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recurringScheduleId")
                        .value(objectMapper.readTree(firstResponse).path("recurringScheduleId").asText()))
                .andExpect(jsonPath("$.createdLessonCount").value(5));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(5);

        String conflictBody = recurringBody(fixture, "2026-08-03", "2026-08-10", "09:30", 60);
        mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules", fixture.workspaceId())
                        .header("Idempotency-Key", "recurring-conflict")
                        .contentType(MediaType.APPLICATION_JSON).content(conflictBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("RECURRING_SCHEDULE_CONFLICT"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM recurring_schedule", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session", Integer.class)).isEqualTo(5);
    }

    @Test
    void recurringScheduleCanEndFutureScheduledLessonsWithoutChangingEarlierLessons() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String response = mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules", fixture.workspaceId())
                        .header("Idempotency-Key", "recurring-end")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringBody(fixture, "2026-08-03", "2026-08-31", "09:00", 60)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String scheduleId = objectMapper.readTree(response).path("recurringScheduleId").asText();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules/{scheduleId}/end",
                        fixture.workspaceId(), scheduleId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"effectiveUntil\":\"2026-08-17\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ENDED"))
                .andExpect(jsonPath("$.effectiveUntil").value("2026-08-17"))
                .andExpect(jsonPath("$.cancelledLessonCount").value(2));

        assertThat(jdbc.queryForObject("SELECT status FROM recurring_schedule WHERE id = ?", String.class,
                UUID.fromString(scheduleId))).isEqualTo("ENDED");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session WHERE status = 'SCHEDULED'", Integer.class))
                .isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lesson_session WHERE status = 'CANCELLED'", Integer.class))
                .isEqualTo(2);

        mockMvc.perform(post("/api/workspaces/{workspaceId}/recurring-schedules/{scheduleId}/end",
                        fixture.workspaceId(), scheduleId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"effectiveUntil\":\"2026-08-17\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("RECURRING_SCHEDULE_ALREADY_ENDED"));
    }

    @Test
    void managesStudentsAndSubjectsWithinWorkspaceBoundary() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));

        String studentResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/students", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"displayName":" 新学生 ","disambiguationNote":" 高一 "}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("新学生"))
                .andExpect(jsonPath("$.disambiguationNote").value("高一"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andReturn().getResponse().getContentAsString();
        UUID studentId = UUID.fromString(objectMapper.readTree(studentResponse).path("id").asText());

        mockMvc.perform(patch("/api/workspaces/{workspaceId}/students/{studentId}",
                        fixture.workspaceId(), studentId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"displayName":"新学生","disambiguationNote":"高一周末班","status":"INACTIVE"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("INACTIVE"));

        String subjectResponse = mockMvc.perform(post("/api/workspaces/{workspaceId}/subjects", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"英语\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("英语"))
                .andReturn().getResponse().getContentAsString();
        UUID subjectId = UUID.fromString(objectMapper.readTree(subjectResponse).path("id").asText());

        mockMvc.perform(post("/api/workspaces/{workspaceId}/subjects", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\" 英语 \"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SUBJECT_NAME_DUPLICATED"));

        mockMvc.perform(patch("/api/workspaces/{workspaceId}/subjects/{subjectId}",
                        UUID.randomUUID(), subjectId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"英语\",\"status\":\"INACTIVE\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("WORKSPACE_NOT_FOUND"));

        mockMvc.perform(patch("/api/workspaces/{workspaceId}/subjects/{subjectId}",
                        fixture.workspaceId(), subjectId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"英语\",\"status\":\"INACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("INACTIVE"));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/bootstrap", fixture.workspaceId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.students[3].id").value(studentId.toString()))
                .andExpect(jsonPath("$.students[3].status").value("INACTIVE"))
                .andExpect(jsonPath("$.subjects[1].id").value(subjectId.toString()))
                .andExpect(jsonPath("$.subjects[1].status").value("INACTIVE"));
    }

    @Test
    void managesLessonGroupsAndKeepsArchivedGroupOutOfActiveSelection() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String createBody = """
                {"name":"周六数学班","studentIds":["%s","%s"]}
                """.formatted(fixture.studentIds().get(0), fixture.studentIds().get(1));

        String created = mockMvc.perform(post("/api/workspaces/{workspaceId}/lesson-groups", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("周六数学班"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.students.length()").value(2))
                .andReturn().getResponse().getContentAsString();
        String groupId = objectMapper.readTree(created).path("id").asText();

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lesson-groups", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("LESSON_GROUP_NAME_DUPLICATED"));

        mockMvc.perform(patch("/api/workspaces/{workspaceId}/lesson-groups/{groupId}", fixture.workspaceId(), groupId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"周六数学班\",\"studentIds\":[\"%s\",\"%s\",\"%s\"],\"status\":\"ACTIVE\"}"
                                .formatted(fixture.studentIds().get(0), fixture.studentIds().get(1), fixture.studentIds().get(2))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.students.length()").value(3));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/lesson-groups/{groupId}/archive", fixture.workspaceId(), groupId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARCHIVED"));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/lesson-groups", fixture.workspaceId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("ARCHIVED"))
                .andExpect(jsonPath("$[0].students.length()").value(3));
    }

    @Test
    void createsMonthlyCompensationRuleVersionsWithoutOverwritingHistory() throws Exception {
        Fixture fixture = bootstrap(0, 12_000, List.of(new Band(2, 3, 18_000)));
        String nextRule = """
                {
                  "effectiveFrom":"2026-09-01",
                  "monthlyBaseSalaryFen":620000,
                  "monthlyObligationMinutes":4200,
                  "bottomSalaryStrategy":"FULL",
                  "shortfallDeductionPerHourFen":0,
                  "durationBasis":"ACTUAL",
                  "thresholdStrategy":"SPLIT_BY_MINUTE",
                  "headcountBasis":"ACTUAL_ATTENDANCE",
                  "oneToOneHourlyRateFen":15000,
                  "groupRateBands":[{"minHeadcount":2,"maxHeadcount":4,"hourlyRateFen":22000}],
                  "outcomePolicies":[{"outcomeCode":"LEAVE","countsTowardObligation":true,"eligibleForPerformance":false}]
                }
                """;

        mockMvc.perform(post("/api/workspaces/{workspaceId}/compensation-rules", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON).content(nextRule))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.versionNumber").value(2))
                .andExpect(jsonPath("$.effectiveFrom").value("2026-09-01"))
                .andExpect(jsonPath("$.monthlyBaseSalaryFen").value(620000));

        mockMvc.perform(get("/api/workspaces/{workspaceId}/compensation-rules", fixture.workspaceId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.versions.length()").value(2))
                .andExpect(jsonPath("$.versions[0].versionNumber").value(2))
                .andExpect(jsonPath("$.versions[1].versionNumber").value(1))
                .andExpect(jsonPath("$.versions[1].effectiveUntil").value("2026-08-31"));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/compensation-rules", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON).content(nextRule))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("RULE_EFFECTIVE_DATE_NOT_AFTER_LATEST"));

        mockMvc.perform(post("/api/workspaces/{workspaceId}/compensation-rules", fixture.workspaceId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(nextRule.replace("2026-09-01", "2026-10-02")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("RULE_EFFECTIVE_DATE_INVALID"));
    }

    @Test
    void agentRunsPersistReplayRejectChangedInputsAndKeepLongResponses() throws Exception {
        Fixture fixture = bootstrap(60, 12_000, List.of(new Band(2, 3, 18_000)));
        UUID conversation = UUID.randomUUID();
        UUID request = UUID.randomUUID();
        String endpoint = "/api/workspaces/" + fixture.workspaceId() + "/agent/runs";
        String claim = objectMapper.writeValueAsString(java.util.Map.of(
                "conversationId", conversation, "fingerprint", "a".repeat(64), "inputJson", "{\"message\":\"安排课程并查询本月\"}"));
        String first = mockMvc.perform(post(endpoint + "/{requestId}/claim", request)
                        .header("X-Agent-Service-Token", "a".repeat(64))
                        .contentType(MediaType.APPLICATION_JSON).content(claim))
                .andExpect(status().isOk()).andExpect(jsonPath("$.claimed").value(true))
                .andReturn().getResponse().getContentAsString();
        String owner = objectMapper.readTree(first).path("ownerToken").asText();
        mockMvc.perform(post(endpoint + "/{requestId}/claim", request).header("X-Agent-Service-Token", "a".repeat(64)).contentType(MediaType.APPLICATION_JSON).content(claim))
                .andExpect(status().isOk()).andExpect(jsonPath("$.claimed").value(false));
        mockMvc.perform(post(endpoint + "/{requestId}/claim", request).contentType(MediaType.APPLICATION_JSON)
                        .header("X-Agent-Service-Token", "a".repeat(64))
                        .content(claim.replace("a".repeat(64), "b".repeat(64))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("AGENT_REQUEST_CONFLICT"));
        mockMvc.perform(post(endpoint + "/{requestId}/claim", UUID.randomUUID()).header("X-Agent-Service-Token", "a".repeat(64)).contentType(MediaType.APPLICATION_JSON).content(claim))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("AGENT_CONVERSATION_BUSY"));
        String result = "{\"version\":1,\"answer\":\"待补充时间\"}";
        String finish = objectMapper.writeValueAsString(java.util.Map.of("ownerToken", owner, "state", "COMPLETED", "resultJson", result));
        mockMvc.perform(put(endpoint + "/{requestId}/result", request).contentType(MediaType.APPLICATION_JSON)
                        .header("X-Agent-Service-Token", "a".repeat(64))
                        .content(finish.replace(owner, UUID.randomUUID().toString())))
                .andExpect(status().isConflict());
        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(put(endpoint + "/{requestId}/result", request).header("X-Agent-Service-Token", "a".repeat(64)).contentType(MediaType.APPLICATION_JSON).content(finish))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.state").value("COMPLETED"));
        }
        mockMvc.perform(get(endpoint + "/conversations/{conversationId}/latest", conversation).header("X-Agent-Service-Token", "a".repeat(64)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run.resultJson").value(result));
        mockMvc.perform(get(endpoint + "/conversations/{conversationId}/latest", UUID.randomUUID()).header("X-Agent-Service-Token", "a".repeat(64)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.run").isEmpty());
        String longReply = "完整回复".repeat(700);
        // H2 cannot execute PostgreSQL ON CONFLICT; seed the parent, then use the real turn mapper.
        jdbc.update("INSERT INTO agent_conversation_memory (workspace_id, conversation_id, summary) VALUES (?, ?, ?)",
                fixture.workspaceId(), conversation, "尚未压缩");
        agentMemory.insertTurn(new com.example.teachingworkbench.agent.persistence.AgentMemoryMapper.ConversationTurnInsert(
                fixture.workspaceId(), conversation, 0, "assistant", longReply));
        mockMvc.perform(get("/api/workspaces/{workspaceId}/agent/memory/conversations/{conversationId}", fixture.workspaceId(), conversation))
                .andExpect(status().isOk()).andExpect(jsonPath("$.recentTurns[0].content").value(longReply));
    }

    private Fixture bootstrap(int obligationMinutes, long oneToOneRate, List<Band> bands) throws Exception {
        String bandJson = bands.stream()
                .map(band -> """
                        {"minHeadcount":%d,"maxHeadcount":%d,"hourlyRateFen":%d}
                        """.formatted(band.min(), band.max(), band.rate()))
                .collect(java.util.stream.Collectors.joining(","));
        String body = """
                {
                  "teacherExternalId": "%s",
                  "timezone": "Asia/Shanghai",
                  "weekStartsOn": 1,
                  "students": [
                    {"displayName":"学生甲"},
                    {"displayName":"学生乙"},
                    {"displayName":"学生丙"}
                  ],
                  "subjects": [{"name":"数学"}],
                  "compensationRule": {
                    "effectiveFrom": "2026-08-01",
                    "monthlyBaseSalaryFen": 500000,
                    "monthlyObligationMinutes": %d,
                    "bottomSalaryStrategy": "FULL",
                    "shortfallDeductionPerHourFen": 0,
                    "durationBasis": "ACTUAL",
                    "thresholdStrategy": "SPLIT_BY_MINUTE",
                    "headcountBasis": "ACTUAL_ATTENDANCE",
                    "oneToOneHourlyRateFen": %d,
                    "groupRateBands": [%s],
                    "outcomePolicies": []
                  }
                }
                """.formatted(UUID.randomUUID(), obligationMinutes, oneToOneRate, bandJson);
        String response = mockMvc.perform(post("/api/workspaces/bootstrap")
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.students.length()").value(3))
                .andReturn().getResponse().getContentAsString();
        JsonNode root = objectMapper.readTree(response);
        List<UUID> students = new java.util.ArrayList<>();
        root.path("students").forEach(student -> students.add(UUID.fromString(student.path("id").asText())));
        return new Fixture(UUID.fromString(root.path("workspace").path("id").asText()),
                UUID.fromString(root.path("subjects").get(0).path("id").asText()), students);
    }

    private JsonNode createLesson(
            Fixture fixture,
            String key,
            String lessonType,
            List<UUID> participants,
            OffsetDateTime start,
            int duration) throws Exception {
        String ids = participants.stream().map(id -> "\"" + id + "\"")
                .collect(java.util.stream.Collectors.joining(","));
        String body = """
                {
                  "subjectId":"%s",
                  "lessonType":"%s",
                  "participantIds":[%s],
                  "plannedStartAt":"%s",
                  "plannedDurationMinutes":%d
                }
                """.formatted(fixture.subjectId(), lessonType, ids, start, duration);
        String response = mockMvc.perform(post("/api/workspaces/{workspaceId}/lessons", fixture.workspaceId())
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private String completedConfirmation(UUID studentId, String actualStart, int minutes, int headcount) {
        return """
                {
                  "expectedVersion":0,
                  "outcomeCode":"COMPLETED",
                  "actualStartAt":"%s",
                  "actualDurationMinutes":%d,
                  "actualAttendeeStudentIds":["%s"],
                  "teacherConfirmedHeadcount":%d
                }
                """.formatted(actualStart, minutes, studentId, headcount);
    }

    private String confirmationCandidateRequest(UUID studentId, long expectedVersion, int minutes, String idempotencyKey) {
        return """
                {
                  "command": {
                    "expectedVersion": %d,
                    "outcomeCode": "COMPLETED",
                    "actualDurationMinutes": %d,
                    "actualAttendeeStudentIds": ["%s"],
                    "teacherConfirmedHeadcount": 1
                  },
                  "sourceMessage": "agent confirmation validation",
                  "idempotencyKey": "%s"
                }
                """.formatted(expectedVersion, minutes, studentId, idempotencyKey);
    }

    private String updateLessonMutationCandidateRequest(
            Fixture fixture,
            String lessonId,
            long expectedVersion,
            String plannedStartAt,
            String idempotencyKey) {
        return """
                {
                  "command": {
                    "type": "UPDATE",
                    "lessonId": "%s",
                    "expectedVersion": %d,
                    "subjectId": "%s",
                    "lessonType": "ONE_TO_ONE",
                    "participantIds": ["%s"],
                    "plannedStartAt": "%s",
                    "plannedDurationMinutes": 60
                  },
                  "sourceMessage": "agent lesson mutation validation",
                  "idempotencyKey": "%s"
                }
                """.formatted(lessonId, expectedVersion, fixture.subjectId(), fixture.studentIds().getFirst(), plannedStartAt,
                idempotencyKey);
    }

    private String cancelLessonMutationCandidateRequest(
            String lessonId,
            long expectedVersion,
            String reason,
            String idempotencyKey) {
        return """
                {
                  "command": {
                    "type": "CANCEL",
                    "lessonId": "%s",
                    "expectedVersion": %d,
                    "reason": "%s"
                  },
                  "sourceMessage": "agent lesson mutation validation",
                  "idempotencyKey": "%s"
                }
                """.formatted(lessonId, expectedVersion, reason, idempotencyKey);
    }

    private String recurringBody(
            Fixture fixture,
            String effectiveFrom,
            String effectiveUntil,
            String time,
            int durationMinutes) {
        return """
                {
                  "subjectId":"%s",
                  "lessonType":"ONE_TO_ONE",
                  "participantIds":["%s"],
                  "effectiveFrom":"%s",
                  "effectiveUntil":"%s",
                  "plannedStartTime":"%s",
                  "plannedDurationMinutes":%d,
                  "weekdays":[1]
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().getFirst(),
                effectiveFrom, effectiveUntil, time, durationMinutes);
    }

    private String recurringCandidateBody(
            Fixture fixture,
            String effectiveFrom,
            String effectiveUntil,
            String time,
            int durationMinutes,
            String idempotencyKey) {
        return """
                {
                  "command": {
                    "subjectId":"%s",
                    "lessonType":"ONE_TO_ONE",
                    "participantIds":["%s"],
                    "effectiveFrom":"%s",
                    "effectiveUntil":"%s",
                    "plannedStartTime":"%s",
                    "plannedDurationMinutes":%d,
                    "weekdays":[1]
                  },
                  "sourceMessage":"agent recurring validation",
                  "idempotencyKey":"%s"
                }
                """.formatted(fixture.subjectId(), fixture.studentIds().getFirst(), effectiveFrom, effectiveUntil,
                time, durationMinutes, idempotencyKey);
    }

    private record Fixture(UUID workspaceId, UUID subjectId, List<UUID> studentIds) {
    }

    private record Band(int min, int max, long rate) {
    }
}
