import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { uploadDir } from './db.js';
import { initSocketServer } from './socket.js';
import { createApiRouter } from './routes.js';

const PORT = Number(process.env.PORT || 3001);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || '*';

export function startServer(port = PORT) {
  const app = express();
  const httpServer = http.createServer(app);

  const corsOrigin =
    CLIENT_ORIGIN.trim() === '*'
      ? true
      : CLIENT_ORIGIN.split(',')
          .map((s) => s.trim().replace(/\/$/, ''))
          .filter(Boolean);

  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use('/uploads', express.static(uploadDir));

  const io = initSocketServer(httpServer, CLIENT_ORIGIN);
  app.use('/api', createApiRouter(io));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'vyron-server', timestamp: new Date().toISOString() });
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve static public assets (e.g. favicon.svg) and production Vite build if present
  const publicPath = path.resolve('./server/public');
  if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath));
  }

  const distPath = path.resolve('./dist');
  const hasFrontendDist = fs.existsSync(path.join(distPath, 'index.html'));
  if (hasFrontendDist) {
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        status: 'ok',
        service: 'vyron-backend',
        health: '/api/health',
      });
    });
  }

  return new Promise<{ httpServer: http.Server; io: ReturnType<typeof initSocketServer> }>((resolve) => {
    httpServer.listen(port, '0.0.0.0', () => {
      console.log(`[VYRON Server] Listening on http://0.0.0.0:${port}`);
      resolve({ httpServer, io });
    });
  });
}

// Start automatically unless imported for testing
const isTestRun = process.env.VYRON_TEST_MODE === '1';
if (!isTestRun) {
  startServer();
}
