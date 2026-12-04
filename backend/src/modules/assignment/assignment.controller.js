'use strict';

const assignmentService = require('./assignment.service');
const prisma = require('../../core/database/prisma.client');

const getStatus = async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'success',
      module: 'assignments',
      serviceStatus: 'OPERATIONAL',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }
};

const getAssignments = async (req, res, next) => {
  try {
    const data = await assignmentService.getAssignments(req.tenantId, req.query);
    res.status(200).json({
      status: 'success',
      count: data.length,
      data
    });
  } catch (err) {
    next(err);
  }
};

const getAssignmentById = async (req, res, next) => {
  try {
    const data = await assignmentService.getAssignmentById(req.tenantId, req.params.id, req.user);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const createAssignment = async (req, res, next) => {
  try {
    const data = await assignmentService.createAssignment(req.tenantId, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: 'Assignment successfully created and published.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const updateAssignment = async (req, res, next) => {
  try {
    const data = await assignmentService.updateAssignment(req.tenantId, req.params.id, req.body, req.user);
    res.status(200).json({
      status: 'success',
      message: 'Assignment successfully updated.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const deleteAssignment = async (req, res, next) => {
  try {
    const data = await assignmentService.deleteAssignment(req.tenantId, req.params.id, req.user);
    res.status(200).json({
      status: 'success',
      message: 'Assignment successfully removed.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const submitAssignment = async (req, res, next) => {
  try {
    const data = await assignmentService.submitAssignment(req.tenantId, req.params.id, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: 'Assignment submission successfully recorded.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getAssignmentSubmissions = async (req, res, next) => {
  try {
    const data = await assignmentService.getAssignmentSubmissions(req.tenantId, req.params.id);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const gradeSubmission = async (req, res, next) => {
  try {
    const data = await assignmentService.gradeSubmission(req.tenantId, req.params.submissionId, req.body, req.user);
    res.status(200).json({
      status: 'success',
      message: 'Submission successfully evaluated and graded.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getStudentAssignments = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toUpperCase();
    const rawParam = String(req.params.studentId || '').trim();
    const resolvedStudentId = rawParam === 'me' ? req.user?.id : rawParam;
    if (role === 'STUDENT' && String(resolvedStudentId) !== String(req.user?.id)) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: Students can only view their own assignment records.'
      });
    }
    if (role === 'PARENT') {
      const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const pid = parseInt(req.user?.id, 10);
      const sid = parseInt(resolvedStudentId, 10);
      const link = (Number.isInteger(pid) && Number.isInteger(sid))
        ? await prisma.parentStudentLink.findFirst({
            where: { tenantId: tid, parentId: pid, studentId: sid },
            select: { id: true }
          }).catch(() => null)
        : null;
      if (!link) {
        return res.status(403).json({
          success: false,
          status: 'fail',
          code: 'AUTH_FORBIDDEN',
          message: 'Access denied: Parents can only view assignment records for their own linked children.'
        });
      }
    }
    const data = await assignmentService.getStudentAssignments(req.tenantId, resolvedStudentId, req.query);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getStatus,
  getAssignments,
  getAssignmentById,
  createAssignment,
  updateAssignment,
  deleteAssignment,
  submitAssignment,
  getAssignmentSubmissions,
  gradeSubmission,
  getStudentAssignments
};
