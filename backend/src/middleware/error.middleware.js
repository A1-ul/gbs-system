const envConfig = require('../core/config/env.config');

class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

const errorHandler = (err, req, res, next) => {
  const rawMessage = String(err.message || 'Something went wrong on the server');
  const lower = rawMessage.toLowerCase();
  const isPrismaErr = lower.includes('prisma') || (err.name && err.name.includes('Prisma'));
  const errCodeStr = String(err.code || '').toUpperCase();

  const rawCode = Number(err.statusCode || err.status);
  let resolvedStatus = Number.isInteger(rawCode) && rawCode >= 400 && rawCode < 600 ? rawCode : 500;
  let cleanMessage = rawMessage;

  if (err.type === 'entity.parse.failed') {
    resolvedStatus = 400;
    cleanMessage = 'The request JSON payload is malformed. Please check your data and try again.';
  } else if (errCodeStr === 'P2025') {
    resolvedStatus = 404;
    cleanMessage = 'Requested database record was not found.';
  } else if (errCodeStr === 'P2002' || errCodeStr === '23505') {
    resolvedStatus = 409;
    cleanMessage = 'A record with these unique details already exists.';
  } else if (errCodeStr === 'P2003' || errCodeStr === 'P2000' || errCodeStr === '23503' || errCodeStr === '22P02') {
    resolvedStatus = 400;
    cleanMessage = 'Invalid reference or field value supplied for database operation.';
  } else if (isPrismaErr) {
    resolvedStatus = 503;
    cleanMessage = 'Database service is currently unavailable. Please retry shortly.';
  }

  const statusLabel = resolvedStatus >= 500 ? 'error' : 'fail';

  if (envConfig.env === 'development') {
    res.status(resolvedStatus).json({
      success: false,
      status: statusLabel,
      message: cleanMessage,
      error: err.isOperational ? err : { message: cleanMessage, code: err.code }
    });
  } else {
    if (resolvedStatus >= 500) {
      console.error('ERROR 💥:', err);
    }
    res.status(resolvedStatus).json({
      success: false,
      status: statusLabel,
      message: resolvedStatus >= 500 && !err.isOperational && !isPrismaErr
        ? 'An unexpected internal server error occurred.'
        : cleanMessage
    });
  }
};

module.exports = {
  AppError,
  errorHandler
};
