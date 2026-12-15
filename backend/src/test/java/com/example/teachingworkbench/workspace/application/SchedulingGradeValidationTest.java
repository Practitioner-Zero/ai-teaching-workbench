package com.example.teachingworkbench.workspace.application;

import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonGroupRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.WorkspaceView;
import com.example.teachingworkbench.workspace.persistence.CompensationRuleVersionRepository;
import com.example.teachingworkbench.workspace.persistence.LessonGroupRepository;
import com.example.teachingworkbench.workspace.persistence.LessonSessionRepository;
import com.example.teachingworkbench.workspace.persistence.RecurringScheduleRepository;
import com.example.teachingworkbench.workspace.persistence.StudentEntity;
import com.example.teachingworkbench.workspace.persistence.StudentRepository;
import com.example.teachingworkbench.workspace.persistence.SubjectEntity;
import com.example.teachingworkbench.workspace.persistence.SubjectRepository;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceEntity;
import com.example.teachingworkbench.workspace.persistence.TeacherWorkspaceRepository;
import com.example.teachingworkbench.workspace.persistence.WorkbenchCommandRepository;
import com.example.teachingworkbench.workspace.persistence.WorkbenchQueryRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SchedulingGradeValidationTest {
    @Mock private WorkbenchQueryRepository queryRepository;
    @Mock private WorkbenchCommandRepository commandRepository;
    @Mock private TeacherWorkspaceRepository workspaceRepository;
    @Mock private StudentRepository studentRepository;
    @Mock private SubjectRepository subjectRepository;
    @Mock private CompensationRuleVersionRepository ruleRepository;
    @Mock private LessonSessionRepository lessonRepository;
    @Mock private RecurringScheduleRepository recurringScheduleRepository;
    @Mock private LessonGroupRepository lessonGroupRepository;

    private WorkbenchService service;
    private UUID workspaceId;
    private StudentEntity gao2A;
    private StudentEntity gao2B;
    private StudentEntity chu3A;
    private StudentEntity noGradeA;
    private StudentEntity noGradeB;
    private SubjectEntity pureEnglish;
    private SubjectEntity chu3English;

    @BeforeEach
    void setUp() {
        service = new WorkbenchService(
                queryRepository, commandRepository, workspaceRepository,
                studentRepository, subjectRepository, ruleRepository,
                lessonRepository, recurringScheduleRepository, lessonGroupRepository);

        workspaceId = UUID.randomUUID();
        TeacherWorkspaceEntity workspace = new TeacherWorkspaceEntity(
                workspaceId, "demo_teacher", "Asia/Shanghai", (short) 1, "boot-key");
        lenient().when(workspaceRepository.selectById(workspaceId)).thenReturn(workspace);
        lenient().when(queryRepository.findScheduleRanges(eq(workspaceId), eq("CANCELLED"))).thenReturn(List.of());
        lenient().when(queryRepository.findScheduleRanges(eq(workspaceId), eq("CANCELLED"), any())).thenReturn(List.of());

        gao2A = new StudentEntity(UUID.randomUUID(), workspaceId, "张小明", "高二", "周末班", "ACTIVE");
        gao2B = new StudentEntity(UUID.randomUUID(), workspaceId, "周子涵", "高二", "提高班", "ACTIVE");
        chu3A = new StudentEntity(UUID.randomUUID(), workspaceId, "李思思", "初三", "冲刺班", "ACTIVE");
        noGradeA = new StudentEntity(UUID.randomUUID(), workspaceId, "王成", null, "成人英语", "ACTIVE");
        noGradeB = new StudentEntity(UUID.randomUUID(), workspaceId, "赵敏", null, "成人英语", "ACTIVE");

        pureEnglish = new SubjectEntity(UUID.randomUUID(), workspaceId, "英语", "ACTIVE");
        chu3English = new SubjectEntity(UUID.randomUUID(), workspaceId, "初三英语", "ACTIVE");

        lenient().when(subjectRepository.findByIdAndWorkspaceIdAndStatus(pureEnglish.getId(), workspaceId, "ACTIVE"))
                .thenReturn(pureEnglish);
        lenient().when(subjectRepository.findByIdAndWorkspaceIdAndStatus(chu3English.getId(), workspaceId, "ACTIVE"))
                .thenReturn(chu3English);
    }

    private void stubStudents(StudentEntity... entities) {
        List<StudentEntity> list = List.of(entities);
        List<UUID> ids = list.stream().map(StudentEntity::getId).toList();
        when(studentRepository.findAllActiveByIds(workspaceId, "ACTIVE", ids)).thenReturn(list);
    }

    @Test
    void allowsSameGradeGroupLessonPreview() {
        stubStudents(gao2A, gao2B);
        var preview = service.previewLesson(workspaceId, new CreateLessonRequest(
                pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId(), gao2B.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60));
        assertEquals(2, preview.participants().size());
    }

    @Test
    void rejectsCrossGradeGroupLesson() {
        stubStudents(gao2A, chu3A);
        ApiException ex = assertThrows(ApiException.class, () -> service.previewLesson(workspaceId, new CreateLessonRequest(
                pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId(), chu3A.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60)));
        assertEquals("GROUP_GRADE_MISMATCH", ex.code());
    }

    @Test
    void rejectsMixedGradedAndUngradedGroupLesson() {
        stubStudents(gao2A, noGradeA);
        ApiException ex = assertThrows(ApiException.class, () -> service.previewLesson(workspaceId, new CreateLessonRequest(
                pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId(), noGradeA.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60)));
        assertEquals("GROUP_GRADE_MISMATCH", ex.code());
    }

    @Test
    void allowsAllUngradedGroupLessonForNonK12Compatibility() {
        stubStudents(noGradeA, noGradeB);
        var preview = service.previewLesson(workspaceId, new CreateLessonRequest(
                pureEnglish.getId(), LessonType.GROUP, List.of(noGradeA.getId(), noGradeB.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60));
        assertEquals(2, preview.participants().size());
    }

    @Test
    void rejectsSubjectGradePrefixMismatch() {
        stubStudents(gao2A);
        ApiException ex = assertThrows(ApiException.class, () -> service.previewLesson(workspaceId, new CreateLessonRequest(
                chu3English.getId(), LessonType.ONE_TO_ONE, List.of(gao2A.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60)));
        assertEquals("SUBJECT_GRADE_MISMATCH", ex.code());
    }

    @Test
    void allowsSubjectGradePrefixMatch() {
        stubStudents(chu3A);
        var preview = service.previewLesson(workspaceId, new CreateLessonRequest(
                chu3English.getId(), LessonType.ONE_TO_ONE, List.of(chu3A.getId()),
                OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60));
        assertEquals("初三英语", preview.subject().name());
    }

    @Test
    void rejectsCrossGradeRecurringSchedule() {
        stubStudents(gao2A, chu3A);
        ApiException ex = assertThrows(ApiException.class, () -> service.previewRecurringSchedule(workspaceId,
                new RecurringScheduleRequest(
                        pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId(), chu3A.getId()),
                        LocalDate.of(2026, 12, 20), LocalDate.of(2027, 1, 10),
                        LocalTime.of(10, 0), 60, List.of(7))));
        assertEquals("GROUP_GRADE_MISMATCH", ex.code());
    }

    @Test
    void rejectsCrossGradeLessonUpdatePreview() {
        UUID lessonId = UUID.randomUUID();
        when(queryRepository.findLessonRow(workspaceId, lessonId)).thenReturn(Optional.of(
                new WorkbenchQueryRepository.LessonRow(
                        lessonId, LessonType.GROUP, OffsetDateTime.parse("2026-12-20T10:00:00+08:00"),
                        60, "SCHEDULED", 1L)));
        stubStudents(gao2A, chu3A);
        ApiException ex = assertThrows(ApiException.class, () -> service.previewLessonUpdate(workspaceId, lessonId,
                new UpdateLessonRequest(
                        1L, pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId(), chu3A.getId()),
                        OffsetDateTime.parse("2026-12-20T11:00:00+08:00"), 60)));
        assertEquals("GROUP_GRADE_MISMATCH", ex.code());
    }

    @Test
    void rejectsCrossGradeLessonGroupCreation() {
        when(lessonGroupRepository.countByWorkspaceAndName(workspaceId, "混龄班")).thenReturn(0L);
        stubStudents(gao2A, chu3A);
        ApiException ex = assertThrows(ApiException.class, () -> service.createLessonGroup(workspaceId,
                new CreateLessonGroupRequest("混龄班", List.of(gao2A.getId(), chu3A.getId()))));
        assertEquals("GROUP_GRADE_MISMATCH", ex.code());
    }

    @Test
    void rejectsGroupWithSingleStudentAndOneToOneWithTwoStudents() {
        ApiException groupEx = assertThrows(ApiException.class, () -> service.previewLesson(workspaceId,
                new CreateLessonRequest(
                        pureEnglish.getId(), LessonType.GROUP, List.of(gao2A.getId()),
                        OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60)));
        assertEquals("GROUP_PARTICIPANTS_INVALID", groupEx.code());

        ApiException oneEx = assertThrows(ApiException.class, () -> service.previewLesson(workspaceId,
                new CreateLessonRequest(
                        pureEnglish.getId(), LessonType.ONE_TO_ONE, List.of(gao2A.getId(), gao2B.getId()),
                        OffsetDateTime.parse("2026-12-20T10:00:00+08:00"), 60)));
        assertEquals("ONE_TO_ONE_PARTICIPANT_INVALID", oneEx.code());
    }
}
