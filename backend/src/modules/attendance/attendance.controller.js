'use strict';

const attendanceService = require('./attendance.service');
const prisma = require('../../core/database/prisma.client');

const getStatus = async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'success',
      module: 'attendance',
      serviceStatus: 'OPERATIONAL',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }
};

const getClassRoster = async (req, res, next) => {
  try {
    const data = await attendanceService.getClassRoster(req.tenantId, req.params.classId);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const markBatchAttendance = async (req, res, next) => {
  try {
    const data = await attendanceService.markBatchAttendance(req.tenantId, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: `Successfully marked attendance for ${data.metrics.totalMarked} students.`,
      data
    });
  } catch (err) {
    next(err);
  }
};

const markSingleAttendance = async (req, res, next) => {
  try {
    const data = await attendanceService.markSingleStudentAttendance(req.tenantId, req.body, req.user);
    res.status(200).json({
      status: 'success',
      message: 'Student attendance marked successfully.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getClassAttendance = async (req, res, next) => {
  try {
    const data = await attendanceService.getClassAttendance(req.tenantId, req.params.classId, req.query);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getStudentAttendance = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toUpperCase();
    const rawParam = String(req.params.studentId || '').trim();
    const resolvedStudentId = rawParam === 'me' ? req.user?.id : rawParam;
    if (role === 'STUDENT' && String(resolvedStudentId) !== String(req.user?.id)) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: Students can only view their own attendance history.'
      });
    }
    if (role === 'PARENT') {
      const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const sid = parseInt(resolvedStudentId, 10);
      if (!Number.isInteger(sid) || sid <= 0) {
        return res.status(400).json({
          success: false,
          status: 'fail',
          message: 'Valid positive numeric studentId is required.'
        });
      }
      const parentIds = new Set();
      const pid = parseInt(req.user?.id, 10);
      if (Number.isInteger(pid) && pid > 0) parentIds.add(pid);
      const email = String(req.user?.email || '').trim().toLowerCase();
      if (email) {
        const dbParents = await prisma.user.findMany({
          where: { tenantId: tid, email: { equals: email, mode: 'insensitive' }, isDeleted: false },
          select: { id: true }
        }).catch(() => []);
        dbParents.forEach((p) => { if (Number.isInteger(Number(p.id))) parentIds.add(Number(p.id)); });
      }
      const link = parentIds.size > 0
        ? await prisma.parentStudentLink.findFirst({
            where: { tenantId: tid, parentId: { in: Array.from(parentIds) }, studentId: sid },
            select: { id: true }
          }).catch(() => null)
        : null;
      if (!link) {
        return res.status(403).json({
          success: false,
          status: 'fail',
          code: 'AUTH_FORBIDDEN',
          message: 'Access denied: Parents can only view attendance history for their own linked children.'
        });
      }
    }
    const data = await attendanceService.getStudentAttendance(req.tenantId, resolvedStudentId, req.query, req.user);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getAttendanceAnalytics = async (req, res, next) => {
  try {
    const data = await attendanceService.getAttendanceAnalytics(req.tenantId, req.query);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (err) {
    next(err);
  }
};

const submitWeeklyReport = async (req, res, next) => {
  try {
    const data = await attendanceService.submitWeeklyReport(req.tenantId, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: 'Weekly attendance report compiled and dispatched to Headmaster executive suite.',
      data
    });
  } catch (err) {
    next(err);
  }
};

const getWeeklyReports = async (req, res, next) => {
  try {
    const data = await attendanceService.getWeeklyReports(req.tenantId);
    res.status(200).json({
      status: 'success',
      data: { reports: data }
    });
  } catch (err) {
    next(err);
  }
};

const crossCheckWeeklyReport = async (req, res, next) => {
  try {
    const data = await attendanceService.crossCheckWeeklyReport(req.tenantId, req.params.reportId, req.user, req.body);
    res.status(200).json({
      status: 'success',
      message: 'Weekly attendance report successfully cross-checked and signed off by Headmaster.',
      data
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getStatus,
  getClassRoster,
  markBatchAttendance,
  markSingleAttendance,
  getClassAttendance,
  getStudentAttendance,
  getAttendanceAnalytics,
  submitWeeklyReport,
  getWeeklyReports,
  crossCheckWeeklyReport
};

