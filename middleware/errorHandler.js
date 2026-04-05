const multer = require('multer');

function sendError(res, status, message) {
  return res.status(status).json({ message });
}

function notFoundHandler(req, res) {
  return sendError(res, 404, 'Not found');
}

function errorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return sendError(res, 413, 'File too large');
  }

  if (err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    return sendError(res, 409, 'Database constraint error');
  }

  if (res.headersSent) {
    return next(err);
  }

  console.error(err);
  return sendError(res, 500, 'Internal server error');
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
