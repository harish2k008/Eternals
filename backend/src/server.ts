import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { pipelineWorker } from './services/pipeline.service.js';
import { logger } from './utils/logger.js';

const app = createApp();
const server = app.listen(env.PORT, '127.0.0.1', () => {
  logger.info('Eternals backend started', {
    port: env.PORT,
    env: env.NODE_ENV,
    geminiConfigured: env.geminiConfigured,
    model: env.GEMINI_MODEL,
    fallbackModel: env.GEMINI_FALLBACK_MODEL?.trim() || null,
    uploadDir: env.uploadDir,
  });
  pipelineWorker.start();
});

async function shutdown(signal: string) {
  logger.info('Shutting down', { signal });
  server.close(async () => {
    try {
      await pipelineWorker.stop();
      await prisma.$disconnect();
      process.exit(0);
    } catch (error) {
      logger.error('Shutdown error', { message: error instanceof Error ? error.message : String(error) });
      process.exit(1);
    }
  });
  setTimeout(() => process.exit(1), 15_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
});
