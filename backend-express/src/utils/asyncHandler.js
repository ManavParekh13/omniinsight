// Express 4 does not catch rejected promises from async handlers: the request just hangs.
// Wrapping each async handler forwards the error to the central error handler instead.
module.exports = function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
};
