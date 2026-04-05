const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, run } = require('../database/db');

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const MIN_PASSWORD_LENGTH = 6;
const SALT_ROUNDS = 10;

function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );
}

async function register(req, res, next) {
  try {
    const { username, password } = req.body;

    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      !USERNAME_REGEX.test(username) ||
      password.length < MIN_PASSWORD_LENGTH
    ) {
      return res.status(400).json({
        message:
          'Invalid input. Username must be 3-20 characters (letters, numbers, underscore), password min 6 characters.',
      });
    }

    const existingUser = await get('SELECT id FROM users WHERE username = ?', [username]);
    if (existingUser) {
      return res.status(400).json({ message: 'Username already exists' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const result = await run(
      'INSERT INTO users (username, password_hash) VALUES (?, ?)',
      [username, passwordHash]
    );

    const user = { id: result.id, username, role: 'user' };
    const token = generateToken(user);

    return res.status(200).json({ token, user });
  } catch (error) {
    return next(error);
  }
}

async function login(req, res, next) {
  try {
    const { username, password } = req.body;

    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const user = await get(
      "SELECT id, username, CASE WHEN role = 'admin' THEN 'admin' ELSE 'user' END AS role, password_hash FROM users WHERE username = ?",
      [username]
    );

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    await run('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);

    const safeUser = { id: user.id, username: user.username, role: user.role };
    const token = generateToken(safeUser);

    return res.status(200).json({ token, user: safeUser });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  register,
  login,
};
