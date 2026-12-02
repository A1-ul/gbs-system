const facilityService = require('./facility.service');
const { resolveTenantId } = require('../../utils/resolveTenantId');

class FacilityController {
  async getTickets(req, res, next) {
    try {
      const tenantId = resolveTenantId(req, 1);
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
      const tenantId = resolveTenantId(req, 1);
      const ticket = await facilityService.createTicket(tenantId, req.body);
      res.status(201).json({ success: true, message: 'Facility ticket created successfully.', data: ticket });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async updateTicketStatus(req, res, next) {
    try {
      const tenantId = resolveTenantId(req, 1);
      const updated = await facilityService.updateTicketStatus(req.params.id, tenantId, req.body);
      res.status(200).json({ success: true, message: 'Ticket status updated.', data: updated });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async getStats(req, res, next) {
    try {
      const tenantId = resolveTenantId(req, 1);
      const stats = await facilityService.getStats(tenantId);
      res.status(200).json({ success: true, data: stats });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new FacilityController();
