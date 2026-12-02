"use strict";

/*
==================================================
DOCUMENT CONTROLLER
ENTERPRISE HARDENED
COMMONJS ONLY
==================================================
*/

let documentService = null;

try {

    documentService =
        require(
            "./document.service"
        );

} catch (error) {

    console.error(
        "[DOCUMENT] SERVICE LOAD FAILURE:",
        error.message
    );
}

function serviceAvailable() {

    return Boolean(

        documentService &&

        typeof documentService.getStatus === "function" &&

        typeof documentService.getDocuments === "function" &&

        typeof documentService.getDocumentById === "function"
    );
}

function resolveErrStatus(error) {
    const code = Number(error?.statusCode || error?.status);
    return Number.isInteger(code) && code >= 400 && code < 600 ? code : 500;
}

async function status(req, res, next) {
    try {
        if (!serviceAvailable()) {
            return res.status(503).json({
                success: false,
                message: "Document service unavailable"
            });
        }
        const result = await documentService.getStatus();
        return res.status(200).json(result);
    } catch (error) {
        console.error("[DOCUMENT STATUS ERROR]", error);
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({
            success: false,
            message: error.message || "Document status failed"
        });
    }
}

async function getAll(req, res, next) {
    try {
        const result = await documentService.getDocuments();
        return res.status(200).json(result);
    } catch (error) {
        console.error("[DOCUMENT GETALL ERROR]", error);
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({
            success: false,
            message: error.message || "Failed to retrieve documents"
        });
    }
}

async function getById(req, res, next) {
    try {
        const result = await documentService.getDocumentById(req.params.id);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("[DOCUMENT GETBYID ERROR]", error);
        if (typeof next === "function") return next(error);
        return res.status(resolveErrStatus(error)).json({
            success: false,
            message: error.message || "Failed to retrieve document"
        });
    }
}

module.exports =
    Object.freeze({

        status,
        getAll,
        getById
    });