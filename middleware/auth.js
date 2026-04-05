const jwt = require('jsonwebtoken');
const { get } = require('../db/pool');

async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.split(' ')[1];
  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    return res.status(500).json({ message: 'Server misconfiguration' });
  }

  let decoded;

  try {
    decoded = jwt.verify(token, jwtSecret);
  } catch (error) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const userId = decoded.id ?? decoded.user_id;

  if (userId === undefined || userId === null) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const user = await get(
      "SELECT id, username, CASE WHEN role = 'admin' THEN 'admin' ELSE 'user' END AS role, created_at, last_active_at FROM users WHERE id = ?",
      [userId]
    );

    if (!user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    req.user = user;
    req.authToken = token;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = authMiddleware;
