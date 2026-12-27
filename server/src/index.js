import { hasNonPlaceholderKeyInFile, loadConfig, loadEnvFile } from './config.js';
import { createLogger } from './logger.js';
import { createBriefReadyServer } from './server.js';

const envLoadResult = loadEnvFile();
const config = loadConfig();
const logger = createLogger(config.logLevel);
const server = createBriefReadyServer({ config, logger });

server.listen(config.port, config.host, () => {
  logger.info('server_started', {
    host: config.host,
    port: config.port,
    model: config.geminiModel,
    envFileFound: envLoadResult.loaded,
    aiConfigured: Boolean(config.geminiApiKey),
    allowedOrigins: config.allowedOrigins,
  });
  if (!config.geminiApiKey) {
    let hint;
    if (!envLoadResult.loaded && hasNonPlaceholderKeyInFile()) {
      hint =
        'server/.env was not found, but a non-placeholder GEMINI_API_KEY was detected in server/.env.example. Move your key into server/.env (which is gitignored) and reset server/.env.example.';
    } else if (!envLoadResult.loaded) {
      hint =
        'server/.env was not found. Copy server/.env.example to server/.env and set GEMINI_API_KEY to enable live AI analysis.';
    } else {
      hint =
        'server/.env was loaded, but GEMINI_API_KEY is missing, empty, or still set to a placeholder value.';
    }
    logger.warn('ai_key_missing', {
      envFileFound: envLoadResult.loaded,
      envFilePath: envLoadResult.path,
      hint,
    });
  }
});

function shutdown(signal) {
  logger.info('server_shutdown', { signal });
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
