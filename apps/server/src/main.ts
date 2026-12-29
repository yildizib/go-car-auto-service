import { createApp } from './app/app.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = await createApp();
await app.listen({ host: '0.0.0.0', port: env.PORT });
