const express = require('express');
const academicController = require('./academic.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const router = express.Router();

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

const LEADERSHIP_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];

// 1. Classes Endpoints
router.get('/classes', academicController.getClasses);
router.get('/classes/:id', academicController.getClassById);
router.post('/classes', restrictTo(...LEADERSHIP_ROLES), academicController.createClass);
router.put('/classes/:id', restrictTo(...LEADERSHIP_ROLES), academicController.updateClass);
router.delete('/classes/:id', restrictTo(...LEADERSHIP_ROLES), academicController.deleteClass);
router.post('/classes/seed-curriculum', restrictTo(...LEADERSHIP_ROLES), academicController.seedCurriculum);

// 2. Subjects Endpoints
router.get('/subjects', academicController.getSubjects);
router.get('/subjects/:id', academicController.getSubjectById);
router.get('/classes/:classId/subjects', academicController.getSubjects);
router.post('/subjects', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.createSubject);
router.put('/subjects/:id', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.updateSubject);
router.delete('/subjects/:id', restrictTo(...LEADERSHIP_ROLES), academicController.deleteSubject);

// 3. Exams Endpoints
router.get('/exams', academicController.getExams);
router.post('/exams', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.createExam);

// 4. Academic Planning & Promotion (Headmaster / Admin only)
router.get('/planner', academicController.getAcademicPlanner);
router.post('/planner', restrictTo(...LEADERSHIP_ROLES), academicController.saveAcademicPlan);
router.post('/promote-students', restrictTo(...LEADERSHIP_ROLES), academicController.promoteStudents);
router.put('/students/:studentId/class', restrictTo(...LEADERSHIP_ROLES), academicController.updateStudentClass);
router.post('/students/update-class', restrictTo(...LEADERSHIP_ROLES), academicController.updateStudentClass);

// 5. Teacher Lesson Plans & Notes Vetting (NaCCA Learner-Centred Suite: Yearly, Termly, Weekly, Lesson Notes)
router.get('/lesson-plans/templates', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.getLessonPlanTemplates);
router.post('/lesson-plans/quality-check', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.evaluateLessonPlanQuality);
router.get('/lesson-plans', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.getTeacherLessonPlans);
router.post('/lesson-plans', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.submitTeacherLessonPlan);
router.put('/lesson-plans/:id', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.updateTeacherLessonPlan);
router.delete('/lesson-plans/:id', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.deleteTeacherLessonPlan);
router.put('/lesson-plans/:id/vet', restrictTo(...LEADERSHIP_ROLES), academicController.vetTeacherLessonPlan);
router.post('/lesson-plans/directive', restrictTo(...LEADERSHIP_ROLES), academicController.broadcastFacultyDirective);
router.get('/lesson-plans/directives', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.getFacultyDirectives);

// 6. Student Compliance & Non-Participants Ledger (Missed Exams, Missing Assignments, Chronic Absentees + Headmaster->Secretary Phone Checkup Loop)
router.get('/defaulters-report', restrictTo(...LEADERSHIP_ROLES, 'TEACHER', 'SECRETARY', 'HR'), academicController.getDefaultersReport);
router.post('/defaulters-report/sync', restrictTo(...LEADERSHIP_ROLES, 'TEACHER'), academicController.syncDefaultersReport);
router.get('/defaulters-followups', restrictTo(...LEADERSHIP_ROLES, 'SECRETARY', 'TEACHER'), academicController.getDefaultersFollowups);
router.post('/defaulters-followups', restrictTo(...LEADERSHIP_ROLES), academicController.dispatchDefaultersToSecretary);
router.patch('/defaulters-followups/:id/report', restrictTo('SECRETARY', ...LEADERSHIP_ROLES), academicController.submitSecretaryFollowupReport);

module.exports = router;