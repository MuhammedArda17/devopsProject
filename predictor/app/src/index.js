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

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

app.get('/health', wrap(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.get('/api/matches', wrap(async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM matches ORDER BY kickoff');
  res.json(rows);
}));

app.post('/api/matches', wrap(async (req, res) => {
  const { home_team, away_team, kickoff } = req.body;
  if (!home_team || !away_team || !kickoff) {
    return res.status(400).json({ error: 'home_team, away_team en kickoff zijn verplicht' });
  }
  const { rows } = await pool.query(
    'INSERT INTO matches (home_team, away_team, kickoff) VALUES ($1, $2, $3) RETURNING *',
    [home_team, away_team, kickoff]
  );
  res.status(201).json(rows[0]);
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
