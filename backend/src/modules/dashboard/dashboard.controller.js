"use strict";

/*
==================================================
DASHBOARD CONTROLLER
ENTERPRISE HARDENED
COMMONJS ONLY
==================================================
*/

let dashboardService = null;

try {

    dashboardService =
        require(
            "./dashboard.service"
        );

} catch (error) {

    console.error(
        "[DASHBOARD] SERVICE LOAD FAILURE:",
        error.message
    );
}

function serviceAvailable() {

    return Boolean(
        dashboardService &&
        typeof dashboardService.getStatus === "function" &&
        typeof dashboardService.getDashboard === "function"
    );
}

async function status(req, res, next) {
    try {
        if (!serviceAvailable()) {
            return res.status(503).json({
                success: false,
                message: "Dashboard service unavailable"
            });
        }
        const result = await dashboardService.getStatus();
        return res.status(200).json(result);
    } catch (error) {
        console.error("[DASHBOARD STATUS ERROR]", error);
        if (typeof next === "function") return next(error);
        const code = Number(error?.statusCode || error?.status);
        return res.status(Number.isInteger(code) && code >= 400 && code < 600 ? code : 500).json({
            success: false,
            message: error.message || "Dashboard status failed"
        });
    }
}

async function dashboard(req, res, next) {
    try {
        if (!serviceAvailable()) {
            return res.status(503).json({
                success: false,
                message: "Dashboard service unavailable"
            });
        }
        const result = await dashboardService.getDashboard();
        return res.status(200).json(result);
    } catch (error) {
        console.error("[DASHBOARD ERROR]", error);
        if (typeof next === "function") return next(error);
        const code = Number(error?.statusCode || error?.status);
        return res.status(Number.isInteger(code) && code >= 400 && code < 600 ? code : 500).json({
            success: false,
            message: error.message || "Dashboard retrieval failed"
        });
    }
}

module.exports =
    Object.freeze({

        status,
        dashboard
    });