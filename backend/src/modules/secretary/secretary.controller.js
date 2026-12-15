'use strict';

const secretaryService = require('./secretary.service');

async function getOverview(req, res, next) {
  try {
    const data = await secretaryService.getOverview(req);
    res.status(200).json({ status: 'success', data });
  } catch (err) {
    next(err);
  }
}

async function getRecords(req, res, next) {
  try {
    const data = await secretaryService.listRecords(req);
    res.status(200).json({ status: 'success', data });
  } catch (err) {
    next(err);
  }
}

async function createRecord(req, res, next) {
  try {
    const record = await secretaryService.createRecord(req);
    const label = String(record.recordType || 'RECORD').replace(/_/g, ' ');
    let message = `${label} (${record.referenceCode}) saved cleanly.`;
    if (record.recordType === 'CIRCULAR' && record.announcementSynced) {
      message = `${label} (${record.referenceCode}) saved and published to the live School Announcements Feed.`;
    } else if (record.recordType === 'CIRCULAR' && record.announcementSyncError) {
      message = `${label} (${record.referenceCode}) saved, but School Announcements Feed sync note: ${record.announcementSyncError}`;
    }
    res.status(201).json({
      status: 'success',
      message,
      data: {
        record,
        announcementSynced: Boolean(record.announcementSynced),
        announcementId: record.announcementId || null,
        announcementSyncError: record.announcementSyncError || null
      }
    });
  } catch (err) {
    next(err);
  }
}

async function updateRecord(req, res, next) {
  try {
    const record = await secretaryService.updateRecord(req);
    res.status(200).json({
      status: 'success',
      message: `Record ${record.referenceCode} updated successfully.`,
      data: { record }
    });
  } catch (err) {
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const record = await secretaryService.updateRecordStatus(req);
    res.status(200).json({
      status: 'success',
      message: `Record ${record.referenceCode} updated to ${record.status}.`,
      data: { record }
    });
  } catch (err) {
    next(err);
  }
}

async function deleteRecord(req, res, next) {
  try {
    const result = await secretaryService.deleteRecord(req);
    res.status(200).json({
      status: 'success',
      message: `Record ${result.referenceCode} deleted successfully.`,
      data: result
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getOverview,
  getRecords,
  createRecord,
  updateRecord,
  updateStatus,
  deleteRecord
};
