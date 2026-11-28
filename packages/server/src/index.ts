import { createDb } from './db/client';
import { buildApp } from './app';

const { db } = createDb();
const app = buildApp(db, { logger: true });
await app.listen({ port: Number(process.env.PORT ?? 3001), host: process.env.HOST ?? '127.0.0.1' });
