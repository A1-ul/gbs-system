"use strict";

/*
=========================================
GBS ENTERPRISE VALIDATION MIDDLEWARE
CRASH SAFE • COMMONJS ONLY • PRODUCTION READY
=========================================
*/

const { validationResult } = require("express-validator");
const logger = require("../utils/logger");

function validateMiddleware(req, res, next) {

    try {

        const errors = validationResult(req);

        if (!errors.isEmpty()) {

            const formattedErrors = errors.array({
                onlyFirstError: true
            });

            logger.warn("VALIDATION_FAILED", {
                route: req.originalUrl,
                method: req.method,
                errors: formattedErrors
            });

            return res.status(422).json({
                success: false,
                status: "fail",
                code: "VALIDATION_FAILED",
                error: "VALIDATION_FAILED",
                message: "Validation failed. Please review the highlighted fields.",
                errors: formattedErrors,
                timestamp: new Date().toISOString()
            });
        }

        return next();

    } catch (error) {

        logger.error("VALIDATION_MIDDLEWARE_FAILURE", {
            message: error.message,
            stack: error.stack
        });

        return next(error);
    }
}

module.exports = validateMiddleware;