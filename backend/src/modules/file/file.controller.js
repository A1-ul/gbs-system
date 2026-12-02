"use strict";

const service = require("./file.service");

function resolveErrStatus(error) {
    const code = Number(error?.statusCode || error?.status);
    return Number.isInteger(code) && code >= 400 && code < 600 ? code : 500;
}

async function status(req, res, next) {
    try {
        const result = await service.getStatus();
        return res.status(200).json(result);
    } catch (error) {
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({ success: false, message: error.message });
    }
}

async function getAll(req, res, next) {
    try {
        const result = await service.getFiles();
        return res.status(200).json(result);
    } catch (error) {
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({ success: false, message: error.message });
    }
}

async function getById(req, res, next) {
    try {
        const result = await service.getFileById(req.params.id);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({ success: false, message: error.message });
    }
}

module.exports = Object.freeze({
    status,
    getAll,
    getById
});