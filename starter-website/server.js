const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');

const STARTER_ITEMS = [
  { id: 1, name: 'Starter', plan: 'free' },
  { id: 2, name: 'Grow', plan: 'starter-tier' },
  { id: 3, name: 'Scale', plan: 'cloud-run' }
];

const INITIAL_USERS = [
  { id: 1, name: 'John', email: 'john@example.com' },
  { id: 2, name: 'Jane', email: 'jane@example.com' }
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createStarterApp() {
  const app = express();
  const startedAt = Date.now();
  let users = INITIAL_USERS.map((u) => ({ ...u }));
  let lastGeneratedId = 0;

  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(cors());
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    const t = process.hrtime.bigint();
    const originalWriteHead = res.writeHead.bind(res);
    res.writeHead = (statusCode, ...args) => {
      if (!res.headersSent && !res.hasHeader('Server-Timing')) {
        const durMs = (Number(process.hrtime.bigint() - t) / 1e6).toFixed(2);
        res.setHeader('Server-Timing', `app;dur=${durMs}`);
      }
      return originalWriteHead(statusCode, ...args);
    };
    next();
  });

  const json = (res, status, body) => res.status(status).json(body);

  app.get('/', (_req, res) =>
    json(res, 200, {
      status: 'ok',
      message: 'Express JSON Server is running!',
      version: '1.0.0',
      time: new Date().toISOString()
    })
  );

  app.get('/health', (_req, res) =>
    json(res, 200, {
      status: 'healthy',
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000)
    })
  );

  app.get('/api/items', (_req, res) =>
    json(res, 200, {
      status: 'ok',
      count: STARTER_ITEMS.length,
      items: STARTER_ITEMS
    })
  );

  app.post('/api/echo', (req, res) =>
    json(res, 200, {
      status: 'ok',
      echo: req.body ?? {}
    })
  );

  // Users JSON CRUD routes from uploaded Express JSON server file
  app.get('/api/users', (_req, res) => json(res, 200, users));

  app.get('/api/users/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return json(res, 404, { error: 'User not found' });
    }
    const user = users.find((u) => u.id === id);
    if (!user) {
      return json(res, 404, { error: 'User not found' });
    }
    return json(res, 200, user);
  });

  app.post('/api/users', (req, res) => {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';

    if (!rawName || !rawEmail) {
      return json(res, 400, { error: 'Name and email are required' });
    }
    if (rawName.length > 120 || rawEmail.length > 160 || !EMAIL_RE.test(rawEmail)) {
      return json(res, 400, { error: 'Provide a valid name and email address' });
    }

    const nowId = Date.now();
    const nextId = nowId > lastGeneratedId ? nowId : lastGeneratedId + 1;
    lastGeneratedId = nextId;

    const newUser = {
      id: nextId,
      name: rawName,
      email: rawEmail
    };

    users.push(newUser);
    return json(res, 201, newUser);
  });

  app.delete('/api/users/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return json(res, 404, { error: 'User not found' });
    }
    const initialLength = users.length;
    users = users.filter((u) => u.id !== id);
    if (users.length === initialLength) {
      return json(res, 404, { error: 'User not found' });
    }
    return json(res, 200, { message: 'User deleted successfully' });
  });

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir, { index: false }));
  app.get(['/app', '/starter', '/frontend'], (_req, res) => {
    res.status(200).sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err, _req, res, _next) => {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    return json(res, status, {
      status: 'error',
      message: err instanceof Error ? err.message : 'Unexpected server error'
    });
  });

  app.use((_req, res) => json(res, 404, { status: 'error', message: 'Not found' }));

  return app;
}

const app = createStarterApp();

if (require.main === module) {
  const PORT = Number.parseInt(String(process.env.PORT || '8080').trim(), 10) || 8080;
  const HOST = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  app.listen(PORT, HOST, () => console.log(`Server running at http://${HOST}:${PORT}`));
}

module.exports = { app, createStarterApp, STARTER_ITEMS, INITIAL_USERS };
