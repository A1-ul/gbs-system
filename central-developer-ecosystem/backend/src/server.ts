import { getEnv } from './config/env';
import { createCentralApp } from './app';
import { disconnectPrisma } from './core/database/prisma';

async function start() {
  const env = getEnv();
  const app = createCentralApp();
  const listenPort = Number(process.env.PORT) || env.CENTRAL_PORT;
  const server = app.listen(listenPort, env.CENTRAL_HOST, () => {
    console.log(
      `[GBS-CENTRAL-CONTROL-PLANE] Listening on http://${env.CENTRAL_HOST}:${listenPort} (${env.NODE_ENV})`
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[GBS-CENTRAL-CONTROL-PLANE] Fatal startup error:', err.message);
    process.exit(1);
  });
}
