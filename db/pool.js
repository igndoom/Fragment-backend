const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

const dbFilePath = process.env.DATABASE_PATH || './database/saves.db';
const resolvedDbPath = path.resolve(process.cwd(), dbFilePath);

fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });

const db = new sqlite3.Database(resolvedDbPath, (err) => {
  if (err) {
    console.error('Failed to connect to SQLite database:', err.message);
    return;
  }

  db.serialize(() => {
    db.run('PRAGMA foreign_keys = ON;');
    db.run('PRAGMA busy_timeout = 5000;');

    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        role TEXT NOT NULL DEFAULT 'user',
        last_active_at TIMESTAMP
      );
    `);

    db.run("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'", () => {});
    db.run("ALTER TABLE users ADD COLUMN last_active_at TIMESTAMP", () => {});
    db.run("UPDATE users SET role = 'user' WHERE role IS NULL OR role = 'player'");


    db.run(`
      CREATE TABLE IF NOT EXISTS saves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        filename TEXT NOT NULL,
        data BLOB NOT NULL,
        size INTEGER NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    db.run('CREATE INDEX IF NOT EXISTS idx_saves_user_id ON saves(user_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_saves_created_at ON saves(created_at DESC);');

    db.run(`
      CREATE TABLE IF NOT EXISTS user_stats (
        user_id INTEGER PRIMARY KEY,
        high_score INTEGER NOT NULL DEFAULT 0,
        bricks_broken INTEGER NOT NULL DEFAULT 0,
        rows_cleared INTEGER NOT NULL DEFAULT 0,
        waves_completed INTEGER NOT NULL DEFAULT 0,
        time_played REAL NOT NULL DEFAULT 0,
        games_played INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    db.run('CREATE INDEX IF NOT EXISTS idx_user_stats_user_id ON user_stats(user_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_user_stats_high_score ON user_stats(high_score DESC);');

    db.run(`
      CREATE TABLE IF NOT EXISTS game_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        score INTEGER NOT NULL,
        high_score INTEGER NOT NULL,
        bricks_broken INTEGER NOT NULL,
        rows_cleared INTEGER NOT NULL,
        waves_completed INTEGER NOT NULL,
        time_played REAL NOT NULL,
        games_played INTEGER NOT NULL,
        client_timestamp TEXT NOT NULL,
        server_timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS achievements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        description TEXT,
        icon_url TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS user_achievements (
        user_id INTEGER NOT NULL,
        achievement_id INTEGER NOT NULL,
        earned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, achievement_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE
      );
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS powerups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        effect TEXT NOT NULL,
        duration_ms INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS game_powerups_used (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_history_id INTEGER NOT NULL,
        powerup_id INTEGER NOT NULL,
        timestamp REAL NOT NULL,
        FOREIGN KEY (game_history_id) REFERENCES game_history(id) ON DELETE CASCADE,
        FOREIGN KEY (powerup_id) REFERENCES powerups(id)
      );
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS game_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        current_score INTEGER DEFAULT 0,
        session_data BLOB,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    db.run('CREATE INDEX IF NOT EXISTS idx_game_history_user_id ON game_history(user_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_game_history_score ON game_history(score DESC);');
    db.run('CREATE INDEX IF NOT EXISTS idx_game_history_server_timestamp ON game_history(server_timestamp DESC);');
    db.run('CREATE INDEX IF NOT EXISTS idx_user_achievements_user_id ON user_achievements(user_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_user_achievements_achievement_id ON user_achievements(achievement_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_game_powerups_used_game_id ON game_powerups_used(game_history_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_game_sessions_user_id ON game_sessions(user_id);');
    db.run('CREATE INDEX IF NOT EXISTS idx_game_sessions_status ON game_sessions(status);');
  });
});

const run = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve({ id: this.lastID, changes: this.changes });
    });
  });

const get = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(row);
    });
  });

const all = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(rows);
    });
  });

module.exports = {
  db,
  run,
  get,
  all,
};