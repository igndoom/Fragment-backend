require('dotenv').config();

const express = require('express');
const cors = require('cors');
const multer = require('multer');

const authMiddleware = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { register, login } = require('./controllers/authController');
const statsRoutes = require('./routes/stats');
const {
  listSaves,
  uploadSave,
  downloadSave,
  deleteSave,
} = require('./controllers/saveController');
require('./database/db');

function validateEnv() {
  const requiredVars = ['JWT_SECRET'];
  const missing = requiredVars.filter((name) => !process.env[name]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long');
  }
}

validateEnv();

const app = express();
const port = Number.parseInt(process.env.PORT || '3000', 10);
const maxFileSize = Number.parseInt(process.env.MAX_FILE_SIZE || '52428800', 10);

const corsOptions = {
  origin: 'http://localhost:5173',
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileSize },
});

const authAttempts = new Map();

function authRateLimiter(req, res, next) {
  const key = `${req.ip}:${String(req.body?.username || '').toLowerCase()}`;
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 10;

  const entry = authAttempts.get(key) || { count: 0, start: now };

  if (now - entry.start > windowMs) {
    entry.count = 0;
    entry.start = now;
  }

  entry.count += 1;
  authAttempts.set(key, entry);

  if (entry.count > maxAttempts) {
    return res.status(429).json({ message: 'Too many auth attempts. Try again later.' });
  }

  return next();
}

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use('/api', statsRoutes);

app.post('/auth/register', authRateLimiter, register);
app.post('/auth/login', authRateLimiter, login);

app.get('/api/save/list', authMiddleware, listSaves);
app.post('/api/save/upload', authMiddleware, upload.single('file'), uploadSave);
app.get('/api/save/download/:id', authMiddleware, downloadSave);
app.delete('/api/save/:id', authMiddleware, deleteSave);

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(port, () => {
  console.log(`Backend server running on http://localhost:${port}`);
});
