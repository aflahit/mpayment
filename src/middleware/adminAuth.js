/**
 * Admin authentication middleware.
 * Checks for x-admin-key header or ?adminKey= query param.
 * If ADMIN_KEY env var is not set, admin routes are disabled entirely.
 */

function adminAuth(req, res, next) {
  const adminKey = process.env.ADMIN_KEY;

  if (!adminKey) {
    return res.status(503).json({
      error: 'Admin routes are disabled. Set the ADMIN_KEY environment variable to enable them.',
    });
  }

  const provided = req.headers['x-admin-key'] || req.query.adminKey;

  if (!provided || provided !== adminKey) {
    return res.status(401).json({ error: 'Unauthorized. Provide a valid admin key.' });
  }

  next();
}

module.exports = adminAuth;
