# Fragment Backend

Node.js/Express backend for authentication, save-file management, and gameplay statistics.

## Features

- JWT auth (`register`/`login`) with 24h token expiry
- Password hashing using `bcryptjs` (10 salt rounds)
- SQLite storage for users, saves, lifetime stats, and game history
- Auth middleware with role-aware user context (`user`/`admin`)
- Save upload/download endpoints with ownership checks
- Stats submission endpoint with transaction-based aggregation
- Public leaderboard endpoint
- Admin-only user and record management endpoints
- In-memory auth rate limiting (`10 attempts / 15 min` per IP+username)
- CORS configured for local frontend (`http://localhost:5173`)

## Tech Stack

- Node.js + Express
- SQLite3
- jsonwebtoken
- bcryptjs
- multer (memory storage)
- cors
- dotenv

## Project Structure

```text
.
├── server.js
├── controllers/
│   ├── authController.js
│   └── saveController.js
├── routes/
│   └── stats.js
├── middleware/
│   ├── auth.js
│   └── errorHandler.js
├── database/
│   └── db.js
├── db/
│   └── pool.js
├── .env.example
├── package.json
└── README.md
```

## Environment Variables

Create `.env` from `.env.example`:

```bash
copy .env.example .env
```

Required/optional settings:

- `JWT_SECRET` (required): at least 32 characters
- `PORT` (optional, default `3000`)
- `DATABASE_PATH` (optional, default `./database/saves.db`)
- `MAX_FILE_SIZE` (optional, bytes, default `52428800` = 50MB)
- `NODE_ENV` (optional)

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure environment:

   ```bash
   copy .env.example .env
   ```

3. Set a strong `JWT_SECRET` in `.env`.

4. Run in development:

   ```bash
   npm run dev
   ```

5. Or run in production mode:

   ```bash
   npm start
   ```

Server base URL: `http://localhost:3000`

Health check:

- `GET /health` -> `{ "status": "ok" }`

## Authentication

Send the JWT in all protected endpoints:

```http
Authorization: Bearer <token>
```

### Register

- `POST /auth/register`
- Body:

  ```json
  {
    "username": "player1",
    "password": "secret123"
  }
  ```

Rules:

- `username`: 3-20 chars, letters/numbers/underscore
- `password`: minimum 6 chars

Success response:

```json
{
  "token": "...",
  "user": {
    "id": 1,
    "username": "player1",
    "role": "user"
  }
}
```

### Login

- `POST /auth/login`
- Body:

  ```json
  {
    "username": "player1",
    "password": "secret123"
  }
  ```

Success response shape is the same as register.

## Save Endpoints (Protected)

### List saves

- `GET /api/save/list`
- Response: array of save metadata

### Upload save

- `POST /api/save/upload`
- Content type: `multipart/form-data`
- Field name: `file`
- Max size: controlled by `MAX_FILE_SIZE`

### Download save

- `GET /api/save/download/:id`
- Returns binary file with `application/octet-stream`

### Delete save

- `DELETE /api/save/:id`

## Stats Endpoints

### Submit stats (Protected)

- `POST /api/stats/submit`
- Requires body fields:
  - `user_id`
  - `score`
  - `high_score`
  - `bricks_broken`
  - `rows_cleared`
  - `waves_completed`
  - `time_played`
  - `timestamp` (ISO-8601)
- `user_id` must match the authenticated user

### Get user stats (Protected)

- `GET /api/stats/:user_id`
- Allowed for self or admin
- Returns:
  - `lifetime` aggregate stats
  - `top_games` (top 5 by score)

### Leaderboard (Public)

- `GET /api/leaderboard`
- Top 10 users by high score

## Admin Endpoints (Protected + Admin Role)

- `GET /api/admin/users`
- `GET /api/admin/records`
- `DELETE /api/admin/users/:id`
- `DELETE /api/admin/records/:id`

## Error Handling Notes

- Invalid or missing token -> `401 Unauthorized`
- Ownership/role violations -> `403 Forbidden`
- Missing resources -> `404`
- Multer file too large -> `413 File too large`
- SQLite constraint conflicts -> `409 Database constraint error`

## Frontend / Game Client Integration

- Allowed frontend origin is `http://localhost:5173`
- Always send `Authorization: Bearer <token>` for protected routes
- Save uploads must be `multipart/form-data` with `file`
- Save downloads should be handled as binary data
