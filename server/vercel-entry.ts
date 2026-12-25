import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';
import { createConfiguredApp } from '../server.ts';

if (process.env.VERCEL && !process.env.NODE_ENV) {
  process.env.NODE_ENV = 'production';
}

let appPromise: Promise<express.Express> | null = null;

function getApp(): Promise<express.Express> {
  if (!appPromise) {
    appPromise = createConfiguredApp({ skipFrontend: true }).catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const app = await getApp();
    await new Promise<void>((resolve, reject) => {
      const onDone = () => {
        res.off('finish', onDone);
        res.off('close', onDone);
        resolve();
      };
      res.once('finish', onDone);
      res.once('close', onDone);
      app(req as express.Request, res as express.Response, (err?: unknown) => {
        res.off('finish', onDone);
        res.off('close', onDone);
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (err) {
    console.error('[vercel] Failed to handle request:', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ detail: 'Internal server error' }));
    }
  }
}
