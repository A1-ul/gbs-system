"use strict";

const cdnService = require("./cdn.service");

async function getStatus(req, res, next) {
  try {
    const data = await cdnService.getCDNStatus();
    return res.status(200).json({ status: "success", data });
  } catch (error) {
    return next(error);
  }
}

async function getAssets(req, res, next) {
  try {
    const { category, tenantCode } = req.query;
    const resolvedTenant = tenantCode || req.headers["x-tenant-code"] || null;
    const assets = await cdnService.getAssets(category, resolvedTenant);
    return res.status(200).json({ status: "success", count: assets.length, data: assets });
  } catch (error) {
    return next(error);
  }
}

async function uploadAsset(req, res, next) {
  try {
    const { fileName, category, tenantCode, tenantId, mimeType, fileData } = req.body || {};
    if (!fileName) {
      return res.status(400).json({ status: "fail", message: "fileName is required for CDN ingestion." });
    }
    const asset = await cdnService.uploadAsset({
      fileName,
      category,
      tenantCode: tenantCode || req.headers["x-tenant-code"],
      tenantId: tenantId || req.user?.tenantId || req.headers["x-tenant-id"],
      mimeType,
      fileData
    });
    return res.status(asset.deduplicated ? 200 : 201).json({
      status: "success",
      message: asset.deduplicated
        ? "Identical document detected via SHA-256 content digest. Existing authorized asset reused without storage duplication."
        : "Asset successfully ingested into S3-compatible cloud object store and broadcast to edge CDN nodes.",
      data: asset
    });
  } catch (error) {
    return next(error);
  }
}

async function generatePresignedUrl(req, res, next) {
  try {
    const { assetId, expiresInSeconds, tenantCode } = req.body || {};
    if (!assetId) {
      return res.status(400).json({ status: "fail", message: "assetId is required to generate a presigned URL." });
    }
    const resolvedTenant = tenantCode || req.headers["x-tenant-code"] || null;
    const result = await cdnService.generatePresignedUrl({ assetId, expiresInSeconds, tenantCode: resolvedTenant });
    return res.status(200).json({ status: "success", data: result });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getStatus,
  getAssets,
  uploadAsset,
  generatePresignedUrl
};
