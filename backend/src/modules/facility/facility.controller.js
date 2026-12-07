const facilityService = require('./facility.service');
const { resolveTenantId } = require('../../utils/resolveTenantId');
const { AppError } = require('../../middleware/error.middleware');

function assertTenantScope(req) {
  const tenantId = resolveTenantId(req, 1);
  const role = String(req.user?.role || '').toUpperCase();
  const userTid = parseInt(req.user?.tenantId, 10);
  if (role !== 'DEVELOPER' && userTid) {
    const requestedTid = parseInt(req.query?.tenantId ?? req.body?.tenantId ?? '', 10);
    if (!Number.isNaN(requestedTid) && requestedTid !== userTid) {
      throw new AppError('Cross-tenant facility access is forbidden.', 403);
    }
    return userTid;
  }
  return tenantId;
}

class FacilityController {
  async getTickets(req, res, next) {
    try {
      const tenantId = assertTenantScope(req);
      const filters = {
        status: req.query.status,
        category: req.query.category
      };
      const tickets = await facilityService.getTickets(tenantId, filters);
      res.status(200).json({ success: true, count: tickets.length, data: tickets });
    } catch (err) {
      next(err);
    }
  }

  async createTicket(req, res, next) {
    try {
      const tenantId = assertTenantScope(req);
      const ticket = await facilityService.createTicket(tenantId, req.body, req.user);
      res.status(201).json({ success: true, message: 'Facility ticket created successfully.', data: ticket });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async updateTicketStatus(req, res, next) {
    try {
      const tenantId = assertTenantScope(req);
      const updated = await facilityService.updateTicketStatus(req.params.id, tenantId, req.body, req.user);
      res.status(200).json({ success: true, message: 'Ticket status updated.', data: updated });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async getStats(req, res, next) {
    try {
      const tenantId = assertTenantScope(req);
      const stats = await facilityService.getStats(tenantId);
      res.status(200).json({ success: true, data: stats });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new FacilityController();
