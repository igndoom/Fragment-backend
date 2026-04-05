const express = require('express');
const authMiddleware = require('../middleware/auth');
const { all, get, run } = require('../db/pool');

const router = express.Router();
const GAMES_PLAYED_PER_SUBMISSION = 1;

function sendError(res, status, message) {
  return res.status(status).json({ message });
}

function toIsoDate(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return sendError(res, 403, 'Forbidden');
  }

  return next();
}

function parseInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function parseNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validateSubmission(body) {
  const requiredFields = [
    'user_id',
    'score',
    'high_score',
    'bricks_broken',
    'rows_cleared',
    'waves_completed',
    'time_played',
    'timestamp',
  ];

  for (const field of requiredFields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      return `Missing required field: ${field}`;
    }
  }

  const score = parseInteger(body.score);
  const highScore = parseInteger(body.high_score);
  const bricksBroken = parseInteger(body.bricks_broken);
  const rowsCleared = parseInteger(body.rows_cleared);
  const wavesCompleted = parseInteger(body.waves_completed);
  const timePlayed = parseNumber(body.time_played);

  if (
    score === null ||
    highScore === null ||
    bricksBroken === null ||
    rowsCleared === null ||
    wavesCompleted === null ||
    timePlayed === null
  ) {
    return 'Numeric fields must contain valid numbers';
  }

  if (
    score < 0 ||
    highScore < 0 ||
    bricksBroken < 0 ||
    rowsCleared < 0 ||
    wavesCompleted < 0 ||
    timePlayed < 0
  ) {
    return 'Numeric fields must be non-negative';
  }

  const clientTimestamp = new Date(body.timestamp);
  if (Number.isNaN(clientTimestamp.getTime())) {
    return 'timestamp must be a valid ISO-8601 date string';
  }

  return {
    userId: String(body.user_id),
    score,
    highScore,
    bricksBroken,
    rowsCleared,
    wavesCompleted,
    timePlayed,
    clientTimestamp: clientTimestamp.toISOString(),
  };
}

router.post('/stats/submit', authMiddleware, async (req, res, next) => {
  try {
    const payload = validateSubmission(req.body || {});

    if (typeof payload === 'string') {
      return sendError(res, 400, payload);
    }

    if (String(req.user.id) !== payload.userId) {
      return sendError(res, 403, 'Payload user_id does not match authenticated user');
    }

    await run('BEGIN IMMEDIATE TRANSACTION');

    try {
      await run(
        `
        INSERT INTO user_stats (
          user_id,
          high_score,
          bricks_broken,
          rows_cleared,
          waves_completed,
          time_played,
          games_played,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET
          high_score = CASE
            WHEN excluded.high_score > user_stats.high_score THEN excluded.high_score
            ELSE user_stats.high_score
          END,
          bricks_broken = user_stats.bricks_broken + excluded.bricks_broken,
          rows_cleared = user_stats.rows_cleared + excluded.rows_cleared,
          waves_completed = user_stats.waves_completed + excluded.waves_completed,
          time_played = user_stats.time_played + excluded.time_played,
          games_played = user_stats.games_played + excluded.games_played,
          updated_at = CURRENT_TIMESTAMP
        `,
        [
          req.user.id,
          payload.highScore,
          payload.bricksBroken,
          payload.rowsCleared,
          payload.wavesCompleted,
          payload.timePlayed,
          GAMES_PLAYED_PER_SUBMISSION,
        ]
      );

      const historyInsert = await run(
        `
        INSERT INTO game_history (
          user_id,
          score,
          high_score,
          bricks_broken,
          rows_cleared,
          waves_completed,
          time_played,
          games_played,
          client_timestamp,
          server_timestamp
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `,
        [
          req.user.id,
          payload.score,
          payload.highScore,
          payload.bricksBroken,
          payload.rowsCleared,
          payload.wavesCompleted,
          payload.timePlayed,
          GAMES_PLAYED_PER_SUBMISSION,
          payload.clientTimestamp,
        ]
      );

      await run('COMMIT');

      return res.status(201).json({
        message: 'Stats submitted successfully',
        recordId: historyInsert.id,
      });
    } catch (transactionError) {
      try {
        await run('ROLLBACK');
      } catch (rollbackError) {
        return next(rollbackError);
      }

      return next(transactionError);
    }
  } catch (error) {
    return next(error);
  }
});

router.get('/stats/:user_id', authMiddleware, async (req, res, next) => {
  try {
    if (String(req.params.user_id) !== String(req.user.id) && req.user.role !== 'admin') {
      return sendError(res, 403, 'Forbidden');
    }

    const targetUserId = Number.parseInt(req.params.user_id, 10);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return sendError(res, 400, 'Invalid user id');
    }

    const lifetime = await get(
      `
      SELECT
        user_id,
        COALESCE(MAX(high_score), 0) AS high_score,
        COALESCE(SUM(bricks_broken), 0) AS bricks_broken,
        COALESCE(SUM(games_played), 0) AS games_played,
        COALESCE(SUM(time_played), 0) AS time_played_seconds,
        COALESCE(SUM(score), 0) AS total_score
      FROM game_history
      WHERE user_id = ?
      `,
      [targetUserId]
    );

    const topGames = await all(
      `
      SELECT
        score,
        bricks_broken AS bricks,
        waves_completed AS waves,
        CAST(ROUND(time_played) AS INTEGER) AS time_seconds,
        server_timestamp AS played_at
      FROM game_history
      WHERE user_id = ?
      ORDER BY score DESC, server_timestamp DESC, id DESC
      LIMIT 5
      `,
      [targetUserId]
    );

    const safeLifetime = lifetime || {
      user_id: targetUserId,
      high_score: 0,
      bricks_broken: 0,
      games_played: 0,
      time_played_seconds: 0,
      total_score: 0,
    };

    return res.status(200).json({
      user_id: targetUserId,
      lifetime: {
        bricks_broken: Number(safeLifetime.bricks_broken) || 0,
        total_score: Number(safeLifetime.total_score) || 0,
        games_played: Number(safeLifetime.games_played) || 0,
        time_played_seconds: Number(safeLifetime.time_played_seconds) || 0,
        high_score: Number(safeLifetime.high_score) || 0,
      },
      top_games: topGames.map((row) => ({
        score: Number(row.score) || 0,
        bricks: Number(row.bricks) || 0,
        waves: Number(row.waves) || 0,
        time_seconds: Number(row.time_seconds) || 0,
        played_at: toIsoDate(row.played_at),
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/leaderboard', async (req, res, next) => {
  try {
    const leaderboard = await all(
      `
      SELECT
        us.user_id,
        u.username,
        us.high_score,
        us.games_played
      FROM user_stats us
      INNER JOIN users u ON u.id = us.user_id
      ORDER BY us.high_score DESC, us.updated_at ASC
      LIMIT 10
      `
    );

    return res.status(200).json(
      leaderboard.map((entry, index) => ({
        rank: index + 1,
        user_id: entry.user_id,
        username: entry.username,
        score: Number(entry.high_score) || 0,
        gamesPlayed: Number(entry.games_played) || 0,
      }))
    );
  } catch (error) {
    return next(error);
  }
});

router.get('/admin/users', authMiddleware, requireAdmin, async (req, res, next) => {
  try {
    const users = await all(
      `
      SELECT
        id,
        username,
        CASE WHEN role = 'admin' THEN 'admin' ELSE 'user' END AS role,
        created_at,
        last_active_at
      FROM users
      ORDER BY id ASC
      `
    );

    return res.status(200).json(
      users.map((user) => ({
        id: user.id,
        username: user.username,
        role: user.role,
        createdAt: toIsoDate(user.created_at),
        lastActiveAt: toIsoDate(user.last_active_at),
      }))
    );
  } catch (error) {
    return next(error);
  }
});

router.get('/admin/records', authMiddleware, requireAdmin, async (req, res, next) => {
  try {
    const records = await all(
      `
      SELECT
        gh.id,
        gh.user_id,
        u.username,
        gh.score,
        gh.bricks_broken,
        gh.waves_completed,
        CAST(ROUND(gh.time_played) AS INTEGER) AS time_seconds,
        gh.server_timestamp
      FROM game_history gh
      INNER JOIN users u ON u.id = gh.user_id
      ORDER BY gh.server_timestamp DESC, gh.id DESC
      LIMIT 500
      `
    );

    return res.status(200).json(
      records.map((record) => ({
        id: record.id,
        userId: record.user_id,
        username: record.username,
        score: Number(record.score) || 0,
        bricks: Number(record.bricks_broken) || 0,
        waves: Number(record.waves_completed) || 0,
        timeSeconds: Number(record.time_seconds) || 0,
        createdAt: toIsoDate(record.server_timestamp),
      }))
    );
  } catch (error) {
    return next(error);
  }
});

router.delete('/admin/users/:id', authMiddleware, requireAdmin, async (req, res, next) => {
  try {
    const userId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return sendError(res, 400, 'Invalid user id');
    }

    const target = await get('SELECT id, role FROM users WHERE id = ?', [userId]);
    if (!target) {
      return sendError(res, 404, 'User not found');
    }

    if (target.role === 'admin' && req.user.id !== target.id) {
      return sendError(res, 403, 'Forbidden');
    }

    await run('DELETE FROM users WHERE id = ?', [userId]);

    return res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    return next(error);
  }
});

router.delete('/admin/records/:id', authMiddleware, requireAdmin, async (req, res, next) => {
  try {
    const recordId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(recordId) || recordId <= 0) {
      return sendError(res, 400, 'Invalid record id');
    }

    const existingRecord = await get('SELECT id FROM game_history WHERE id = ?', [recordId]);
    if (!existingRecord) {
      return sendError(res, 404, 'Record not found');
    }

    await run('DELETE FROM game_history WHERE id = ?', [recordId]);

    return res.status(200).json({ message: 'Record deleted successfully' });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;