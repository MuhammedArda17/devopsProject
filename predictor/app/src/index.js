const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: 5432,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
});

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

// Gehele getal >= 0, of NaN
const toInt = (v) => {
  if (Number.isInteger(v)) return v >= 0 ? v : NaN;
  if (typeof v === 'string' && /^\d+$/.test(v)) return parseInt(v, 10);
  return NaN;
};

// Identiteit komt van Authelia via Traefik (forward-auth headers)
const auth = (req, res, next) => {
  const name = req.get('Remote-User');
  if (!name) return res.status(401).json({ error: 'niet ingelogd' });
  req.user = {
    name,
    displayName: req.get('Remote-Name') || name,
    admin: (req.get('Remote-Groups') || '').split(',').includes('admins'),
  };
  next();
};

const adminOnly = (req, res, next) =>
  req.user.admin ? next() : res.status(403).json({ error: 'enkel voor admins' });

app.get('/health', wrap(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.get('/api/me', auth, (req, res) => res.json(req.user));

app.get('/api/matches', auth, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT m.*, p.home_score AS my_home, p.away_score AS my_away
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id AND p.username = $1
      ORDER BY m.kickoff`,
    [req.user.name]
  );
  res.json(rows);
}));

app.post('/api/matches', auth, adminOnly, wrap(async (req, res) => {
  const { home_team, away_team, kickoff } = req.body;
  if (!home_team || !away_team || Number.isNaN(Date.parse(kickoff))) {
    return res.status(400).json({ error: 'home_team, away_team en een geldige kickoff zijn verplicht' });
  }
  const { rows } = await pool.query(
    'INSERT INTO matches (home_team, away_team, kickoff) VALUES ($1, $2, $3) RETURNING *',
    [home_team, away_team, kickoff]
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/matches/:id/result', auth, adminOnly, wrap(async (req, res) => {
  const home = toInt(req.body.home_score);
  const away = toInt(req.body.away_score);
  if (Number.isNaN(home) || Number.isNaN(away)) {
    return res.status(400).json({ error: 'scores moeten gehele getallen zijn' });
  }
  const { rowCount } = await pool.query(
    'UPDATE matches SET home_score = $1, away_score = $2 WHERE id = $3',
    [home, away, req.params.id]
  );
  if (!rowCount) return res.status(404).json({ error: 'wedstrijd niet gevonden' });
  res.json({ ok: true });
}));

app.put('/api/matches/:id/prediction', auth, wrap(async (req, res) => {
  const home = toInt(req.body.home_score);
  const away = toInt(req.body.away_score);
  if (Number.isNaN(home) || Number.isNaN(away)) {
    return res.status(400).json({ error: 'scores moeten gehele getallen zijn' });
  }
  const match = await pool.query('SELECT kickoff FROM matches WHERE id = $1', [req.params.id]);
  if (!match.rowCount) return res.status(404).json({ error: 'wedstrijd niet gevonden' });
  if (new Date(match.rows[0].kickoff) <= new Date()) {
    return res.status(403).json({ error: 'de wedstrijd is al begonnen' });
  }
  await pool.query(
    `INSERT INTO predictions (username, match_id, home_score, away_score)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username, match_id)
     DO UPDATE SET home_score = EXCLUDED.home_score, away_score = EXCLUDED.away_score`,
    [req.user.name, req.params.id, home, away]
  );
  res.json({ ok: true });
}));

app.get('/api/leaderboard', auth, wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT p.username,
            SUM(CASE
                  WHEN p.home_score = m.home_score AND p.away_score = m.away_score THEN 3
                  WHEN SIGN(p.home_score - p.away_score) = SIGN(m.home_score - m.away_score) THEN 1
                  ELSE 0 END)::int AS points,
            SUM(CASE WHEN p.home_score = m.home_score AND p.away_score = m.away_score
                     THEN 1 ELSE 0 END)::int AS exact,
            COUNT(*)::int AS played
       FROM predictions p
       JOIN matches m ON m.id = p.match_id
      WHERE m.home_score IS NOT NULL AND m.away_score IS NOT NULL
      GROUP BY p.username
      ORDER BY points DESC, exact DESC, p.username`
  );
  res.json(rows);
}));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'interne fout' });
});

async function start() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  app.listen(3000, () => console.log('predictor luistert op poort 3000'));
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
