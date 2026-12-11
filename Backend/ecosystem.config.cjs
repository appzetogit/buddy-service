/**
 * PM2 production config for Buddy-service Backend.
 *
 * On VPS:
 *   cd /path/to/Buddy-service/Backend
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 *
 * Requires .env with REDIS_ENABLED=true when using workers.
 */
module.exports = {
  apps: [
    {
      name: 'Buddy-service-backend',
      script: 'server.js',
      cwd: __dirname,
      instances: 2,
      exec_mode: 'cluster',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      // Scale-out pool for PUBLIC READ traffic (catalog, restaurants, banners...). nginx sends those GETs to
      // port 9100 (see docs/performance-scaling.md); everything else - login, orders, payments, Socket.IO,
      // Taxi, riders - stays on the main process above. API_ONLY=true => no sockets / loops / queues here,
      // so any number of instances is safe. Set instances to your CPU count - 1.
      name: 'Buddy-service-api',
      script: 'server.js',
      cwd: __dirname,
      instances: 2,
      exec_mode: 'cluster',
      autorestart: true,
      max_memory_restart: '700M',
      env: {
        NODE_ENV: 'production',
        API_ONLY: 'true',
        PORT: 9100,
        HOST: '127.0.0.1',
        NODE_COMPRESSION: 'false',
      },
    },
    {
      name: 'buddy-worker-order',
      script: 'src/queues/workers/order.worker.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      name: 'buddy-worker-tracking',
      script: 'src/queues/workers/tracking.worker.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      // Push delivery with retry + dead-letter. If this is not running, firebase.service.js
      // detects the absent consumer and falls back to sending inline, so pushes still go out —
      // but without retries. Keep it running in production.
      name: 'buddy-worker-notification',
      script: 'src/queues/workers/notification.worker.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
