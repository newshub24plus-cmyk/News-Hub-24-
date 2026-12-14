import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { Low } from 'lowdb';
import { JSONFile } from 'lowdb/node';
import { NormalizedAdapter } from 'json-server/lib/adapters/normalized-adapter.js';
import { parseWhere } from 'json-server/lib/parse-where.js';
import { isItem, Service } from 'json-server/lib/service.js';
import { getPaystackKeyDiagnostics } from './realMonetization.ts';
import { serverWarmupController } from './serverWarmup.ts';
import {
  attachStrictJsonSecurityHeaders,
  createWakeAttestation,
  getWakeServerInstanceId,
  sanitizeClientNonce
} from './payoutWakeServer.ts';

const RESERVED_QUERY_KEYS = new Set(['_sort', '_page', '_per_page', '_embed', '_where', 'nonce']);
const FORBIDDEN_COLLECTION_KEYS = new Set(['$schema', '__proto__', 'constructor', 'prototype']);
const LIVE_COLLECTIONS = new Set([
  'posts',
  'comments',
  'profile',
  'payout-methods',
  'payoutMethods',
  'withdrawals'
]);

export interface LiveRestArticleRecord {
  id: string;
  slug: string;
  title: string;
  deck: string;
  category: string;
  author: string;
  bureau?: string;
  views: number;
  publishedAt: string;
  readTime?: string;
  tier?: string;
  breaking?: boolean;
  isUserPublished?: boolean;
}

export interface LiveRestCommentRecord {
  id: string;
  articleId: string;
  articleTitle: string;
  authorName: string;
  authorHandle: string;
  country: string;
  body: string;
  helpfulCount: number;
  moderationStatus: string;
  createdAt: string;
}

export interface LiveDbJsonServerDeps {
  dbFilePath: string;
  ensureStartupReconciled: () => Promise<void>;
  getAllArticles: () => LiveRestArticleRecord[];
  createLiveArticle: (input: {
    title: string;
    deck?: string;
    category?: string;
    author?: string;
    bureau?: string;
    body?: string;
  }) => LiveRestArticleRecord;
  updateLiveArticle: (
    idOrSlug: string,
    patch: { title?: string; deck?: string; views?: number }
  ) => LiveRestArticleRecord | null;
  deleteLiveUserArticle: (
    idOrSlug: string
  ) => { deleted?: LiveRestArticleRecord; forbidden?: boolean } | null;
  getComments: () => LiveRestCommentRecord[];
  createLiveComment: (input: {
    postId?: string;
    articleId?: string;
    authorName?: string;
    authorHandle?: string;
    country?: string;
    text?: string;
    body?: string;
  }) =>
    | { ok: true; comment: LiveRestCommentRecord }
    | { ok: false; statusCode: number; error: string };
  patchLiveCommentHelpful: (id: string, delta?: number) => LiveRestCommentRecord | null;
  getLiveProfile: () => Record<string, unknown>;
  getLivePayoutMethods: () => Array<Record<string, unknown>>;
  getLiveWithdrawals: () => Array<Record<string, unknown>>;
  getBalancesSnapshot: () => { availableCents: number; availableUsd: number };
}

function hasForbiddenPrototypeKeys(input: unknown, depth = 0): boolean {
  if (depth > 8 || input === null || typeof input !== 'object') return false;
  if (Array.isArray(input)) {
    return input.some((item) => hasForbiddenPrototypeKeys(item, depth + 1));
  }
  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasForbiddenPrototypeKeys((input as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function normalizeCollectionName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === 'payout-methods') return 'payoutMethods';
  return trimmed;
}

function parseListParams(req: Request, collectionData?: unknown) {
  const rawUrl = req.originalUrl || req.url || '';
  const queryString = rawUrl.split('?')[1] ?? '';
  const params = new URLSearchParams(queryString);
  const filterParams = new URLSearchParams();

  for (const [key, value] of params.entries()) {
    if (!RESERVED_QUERY_KEYS.has(key)) {
      filterParams.append(key, value);
    }
  }

  let where = parseWhere(filterParams.toString());
  if (Array.isArray(collectionData) && collectionData.length > 0) {
    for (const [key, rawVal] of filterParams.entries()) {
      if (!key.includes(':') && !/_([a-z]+)$/.test(key)) {
        const hasStringField = collectionData.some(
          (row) => isItem(row) && typeof row[key] === 'string'
        );
        if (hasStringField && isItem(where[key]) && 'eq' in where[key]) {
          (where[key] as Record<string, unknown>).eq = rawVal;
        }
      }
    }
  }

  const rawWhere = params.get('_where');
  if (typeof rawWhere === 'string') {
    try {
      const parsed = JSON.parse(rawWhere);
      if (isItem(parsed) && !hasForbiddenPrototypeKeys(parsed)) {
        where = parsed;
      }
    } catch {
      // Keep parsed query parameters if _where JSON is invalid
    }
  }

  const pageRaw = params.get('_page');
  const perPageRaw = params.get('_per_page');
  const page = pageRaw === null ? undefined : Number.parseInt(pageRaw, 10);
  const perPage = perPageRaw === null ? undefined : Number.parseInt(perPageRaw, 10);

  return {
    where,
    sort: params.get('_sort') ?? undefined,
    page: Number.isNaN(page) ? undefined : page,
    perPage: Number.isNaN(perPage) ? undefined : perPage,
    embed: req.query['_embed']
  };
}

export async function createDbJsonServerBundle(deps: LiveDbJsonServerDeps): Promise<{
  dbPath: string;
  collections: () => string[];
  syncFromLiveStores: () => Promise<Record<string, unknown>>;
  getSnapshot: () => Record<string, unknown>;
  rootRouter: Router;
  apiRouter: Router;
}> {
  const resolvedPath = path.resolve(deps.dbFilePath);
  const adapter = new JSONFile<Record<string, unknown>>(resolvedPath);
  const normalized = new NormalizedAdapter<Record<string, unknown>>(adapter);
  const db = new Low<Record<string, unknown>>(normalized, {});

  const buildLiveDataSnapshot = (): Record<string, unknown> => {
    const posts = deps.getAllArticles().map((article) => ({
      id: article.id,
      slug: article.slug,
      title: article.title,
      deck: article.deck,
      category: article.category,
      author: article.author,
      bureau: article.bureau ?? 'Global Desk',
      views: article.views,
      publishedAt: article.publishedAt,
      readTime: article.readTime ?? '3 min read',
      tier: article.tier ?? 'wire',
      breaking: Boolean(article.breaking),
      isUserPublished: Boolean(article.isUserPublished),
      accountMode: 'live_production'
    }));

    const comments = deps.getComments().map((c) => ({
      id: c.id,
      postId: c.articleId,
      articleId: c.articleId,
      articleTitle: c.articleTitle,
      authorName: c.authorName,
      authorHandle: c.authorHandle,
      country: c.country,
      text: c.body,
      helpfulCount: c.helpfulCount,
      moderationStatus: c.moderationStatus,
      createdAt: c.createdAt,
      accountMode: 'live_production'
    }));

    return {
      posts,
      comments,
      profile: deps.getLiveProfile(),
      payoutMethods: deps.getLivePayoutMethods(),
      withdrawals: deps.getLiveWithdrawals()
    };
  };

  let syncChain: Promise<void> = Promise.resolve();
  let cachedSnapshot: Record<string, unknown> | null = null;
  let cachedSnapshotAtMs = 0;
  const SNAPSHOT_FAST_TTL_MS = 1_500;

  const getFastLiveDataSnapshot = (forceRebuild = false): Record<string, unknown> => {
    const now = Date.now();
    if (!forceRebuild && cachedSnapshot && now - cachedSnapshotAtMs < SNAPSHOT_FAST_TTL_MS) {
      return cachedSnapshot;
    }
    const freshSnapshot = buildLiveDataSnapshot();
    cachedSnapshot = freshSnapshot;
    cachedSnapshotAtMs = now;
    db.data = freshSnapshot;
    return freshSnapshot;
  };

  const syncFromLiveStores = async (): Promise<Record<string, unknown>> => {
    await deps.ensureStartupReconciled();
    const snapshot = getFastLiveDataSnapshot(true);
    syncChain = syncChain
      .then(async () => {
        await db.write();
      })
      .catch((err) => {
        console.error('[dbJsonServer] Live sync write failed:', err);
      });
    await syncChain;
    return snapshot;
  };

  // Initial sync replaces any placeholder rows on boot with real live News Hub 24+ records
  db.data = getFastLiveDataSnapshot(true);
  try {
    await db.write();
  } catch (err) {
    console.error('[dbJsonServer] Initial db.json write failed:', err);
  }

  const service = new Service(db);

  const getCollectionNames = (): string[] =>
    Object.keys(db.data || {}).filter((k) => !FORBIDDEN_COLLECTION_KEYS.has(k));

  const attachLiveProofHeaders = (req: Request, res: Response, startNs?: bigint) => {
    const paystackDiag = getPaystackKeyDiagnostics();
    const balances = deps.getBalancesSnapshot();
    const attestation = createWakeAttestation({
      nonceEcho: sanitizeClientNonce(req.query.nonce),
      availableCents: balances.availableCents,
      paystackKeyMode: paystackDiag.keyMode,
      gatewayConnected: Boolean(paystackDiag.configured && paystackDiag.patternValid)
    });
    attachStrictJsonSecurityHeaders(res, attestation.signatureHmacSha256);
    res.setHeader('X-NH24-Nonce-Echo', attestation.nonceEcho);
    res.setHeader('X-NH24-Account-Mode', 'live_production');
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Payout-Starting-Server', 'live_ready');
    res.setHeader('X-NH24-Fast-Initiate-Endpoint', '/api/fast/initiate');
    if (startNs !== undefined) {
      const ms = Number(Math.max(0.05, Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
      res.setHeader('X-NH24-Response-Time-Ms', String(ms));
    }
    return attestation;
  };

  const ensureListenerLiveOr503 = (req: Request, res: Response): boolean => {
    const warmup = serverWarmupController.getSnapshot();
    if (!warmup.listenerBoundAt) {
      attachStrictJsonSecurityHeaders(res);
      res.status(503).json({
        ok: false,
        status: 'starting',
        httpStatus: 503,
        genuineHttp200: false,
        fakeHttp200: false,
        serverReady: false,
        nonceEcho: sanitizeClientNonce(req.query.nonce),
        error: 'Live REST server is still binding HTTP listener.'
      });
      return false;
    }
    return true;
  };

  const buildCollectionHandlers = (strict404: boolean): Router => {
    const router = express.Router();

    const validateCollection = async (req: Request, res: Response, next: NextFunction) => {
      const rawName = (req.params.name ?? '').trim();
      const name = normalizeCollectionName(rawName);
      if (
        !name ||
        FORBIDDEN_COLLECTION_KEYS.has(rawName) ||
        FORBIDDEN_COLLECTION_KEYS.has(name) ||
        !LIVE_COLLECTIONS.has(rawName)
      ) {
        if (strict404) {
          attachStrictJsonSecurityHeaders(res);
          res.status(404).json({ ok: false, httpStatus: 404, error: 'Live collection not found' });
          return;
        }
        next('router');
        return;
      }
      if (!ensureListenerLiveOr503(req, res)) return;
      serverWarmupController.noteFastRestActivity(req.originalUrl || req.path);
      try {
        await deps.ensureStartupReconciled();
        getFastLiveDataSnapshot(req.query.fresh === 'true');
      } catch (err) {
        attachStrictJsonSecurityHeaders(res);
        res.status(503).json({
          ok: false,
          status: 'starting',
          httpStatus: 503,
          genuineHttp200: false,
          fakeHttp200: false,
          error: err instanceof Error ? err.message : 'Live store reconciliation unavailable'
        });
        return;
      }
      req.params.name = name;
      next();
    };

    router.get('/:name', validateCollection, (req: Request, res: Response) => {
      const startNs = process.hrtime.bigint();
      const name = String(req.params.name);
      const opts = parseListParams(req, db.data?.[name]);
      const data = service.find(name, opts);
      attachLiveProofHeaders(req, res, startNs);
      if (data === undefined) {
        res.status(404).json({ ok: false, httpStatus: 404, error: 'Not Found' });
        return;
      }
      res.status(200).json(data);
    });

    router.get('/:name/:id', validateCollection, (req: Request, res: Response) => {
      attachLiveProofHeaders(req, res);
      const name = String(req.params.name);
      const id = String(req.params.id);
      let data = service.findById(name, id, req.query as Record<string, unknown>);
      if (data === undefined && name === 'posts') {
        const list = Array.isArray(db.data?.posts) ? (db.data.posts as Array<Record<string, unknown>>) : [];
        data = list.find((item) => item.slug === id);
      }
      if (data === undefined) {
        res.status(404).json({ ok: false, httpStatus: 404, error: 'Not Found' });
        return;
      }
      res.status(200).json(data);
    });

    router.post('/:name', validateCollection, async (req: Request, res: Response, next: NextFunction) => {
      try {
        attachLiveProofHeaders(req, res);
        const name = String(req.params.name);
        if (!isItem(req.body) || hasForbiddenPrototypeKeys(req.body)) {
          res.status(400).json({ ok: false, error: 'Body must be a safe JSON object' });
          return;
        }

        if (name === 'posts') {
          const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
          if (title.length < 6) {
            res.status(400).json({
              ok: false,
              error: 'Provide a live article title of at least 6 characters.'
            });
            return;
          }
          const created = deps.createLiveArticle({
            title,
            deck: typeof req.body.deck === 'string' ? req.body.deck : undefined,
            category: typeof req.body.category === 'string' ? req.body.category : undefined,
            author: typeof req.body.author === 'string' ? req.body.author : undefined,
            bureau: typeof req.body.bureau === 'string' ? req.body.bureau : undefined,
            body: typeof req.body.body === 'string' ? req.body.body : undefined
          });
          await syncFromLiveStores();
          res.status(201).json({ ...created, accountMode: 'live_production' });
          return;
        }

        if (name === 'comments') {
          const created = deps.createLiveComment({
            postId: typeof req.body.postId === 'string' ? req.body.postId : undefined,
            articleId: typeof req.body.articleId === 'string' ? req.body.articleId : undefined,
            authorName: typeof req.body.authorName === 'string' ? req.body.authorName : undefined,
            authorHandle:
              typeof req.body.authorHandle === 'string' ? req.body.authorHandle : undefined,
            country: typeof req.body.country === 'string' ? req.body.country : undefined,
            text: typeof req.body.text === 'string' ? req.body.text : undefined,
            body: typeof req.body.body === 'string' ? req.body.body : undefined
          });
          if (!created.ok) {
            const errResult = created as { ok: false; statusCode: number; error: string };
            res.status(errResult.statusCode).json({ ok: false, error: errResult.error });
            return;
          }
          await syncFromLiveStores();
          const c = created.comment;
          res.status(201).json({
            id: c.id,
            postId: c.articleId,
            articleId: c.articleId,
            articleTitle: c.articleTitle,
            authorName: c.authorName,
            authorHandle: c.authorHandle,
            country: c.country,
            text: c.body,
            helpfulCount: c.helpfulCount,
            moderationStatus: c.moderationStatus,
            createdAt: c.createdAt,
            accountMode: 'live_production'
          });
          return;
        }

        res.status(403).json({
          ok: false,
          error: `Collection "${name}" is managed by authenticated live News Hub 24+ financial endpoints.`
        });
      } catch (err) {
        next(err);
      }
    });

    router.patch('/:name/:id', validateCollection, async (req: Request, res: Response, next: NextFunction) => {
      try {
        attachLiveProofHeaders(req, res);
        const name = String(req.params.name);
        const id = String(req.params.id);
        if (!isItem(req.body) || hasForbiddenPrototypeKeys(req.body)) {
          res.status(400).json({ ok: false, error: 'Body must be a safe JSON object' });
          return;
        }

        if (name === 'posts') {
          const updated = deps.updateLiveArticle(id, {
            title: typeof req.body.title === 'string' ? req.body.title : undefined,
            deck: typeof req.body.deck === 'string' ? req.body.deck : undefined,
            views: typeof req.body.views === 'number' ? req.body.views : undefined
          });
          if (!updated) {
            res.status(404).json({ ok: false, error: 'Live article not found' });
            return;
          }
          await syncFromLiveStores();
          res.status(200).json({ ...updated, accountMode: 'live_production' });
          return;
        }

        if (name === 'comments') {
          const delta = typeof req.body.helpfulDelta === 'number' ? req.body.helpfulDelta : 1;
          const updated = deps.patchLiveCommentHelpful(id, delta);
          if (!updated) {
            res.status(404).json({ ok: false, error: 'Comment not found' });
            return;
          }
          await syncFromLiveStores();
          res.status(200).json({
            id: updated.id,
            postId: updated.articleId,
            articleId: updated.articleId,
            articleTitle: updated.articleTitle,
            authorName: updated.authorName,
            authorHandle: updated.authorHandle,
            country: updated.country,
            text: updated.body,
            helpfulCount: updated.helpfulCount,
            moderationStatus: updated.moderationStatus,
            createdAt: updated.createdAt,
            accountMode: 'live_production'
          });
          return;
        }

        res.status(403).json({
          ok: false,
          error: `Collection "${name}" is protected on live production.`
        });
      } catch (err) {
        next(err);
      }
    });

    router.delete('/:name/:id', validateCollection, async (req: Request, res: Response, next: NextFunction) => {
      try {
        attachLiveProofHeaders(req, res);
        const name = String(req.params.name);
        const id = String(req.params.id);
        if (name === 'posts') {
          const outcome = deps.deleteLiveUserArticle(id);
          if (!outcome) {
            res.status(404).json({ ok: false, error: 'Article not found' });
            return;
          }
          if (outcome.forbidden) {
            res.status(403).json({
              ok: false,
              error: 'Core wire articles cannot be deleted via REST endpoint.'
            });
            return;
          }
          await syncFromLiveStores();
          res.status(200).json({ ok: true, deleted: outcome.deleted });
          return;
        }
        res.status(403).json({
          ok: false,
          error: `Delete is disabled for protected live collection "${name}".`
        });
      } catch (err) {
        next(err);
      }
    });

    return router;
  };

  const apiRouter = express.Router();
  apiRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const startNs = process.hrtime.bigint();
      if (!ensureListenerLiveOr503(req, res)) return;
      serverWarmupController.noteFastRestActivity(req.originalUrl || '/api/json-server');
      await deps.ensureStartupReconciled();
      const snapshot = getFastLiveDataSnapshot(req.query.fresh === 'true');
      const attestation = attachLiveProofHeaders(req, res, startNs);
      const port = process.env.PORT?.trim() || '3000';
      const names = getCollectionNames();
      res.status(200).json({
        ok: true,
        status: 'ready',
        fastApi: true,
        httpStatus: 200,
        genuineHttp200: true,
        fakeHttp200: false,
        serverReady: true,
        payoutStartingServer: true,
        fastInitiateEndpoint: '/api/fast/initiate',
        accountMode: 'live_production',
        sandboxDisabled: true,
        serverInstanceId: getWakeServerInstanceId(),
        attestation,
        banner: `JSON Server started on PORT :${port}`,
        url: `http://localhost:${port}`,
        file: path.basename(resolvedPath),
        endpoints: names.map((name) => `/${name}`),
        apiEndpoints: names.map((name) => `/api/json-server/${name}`),
        collections: names,
        data: snapshot,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });
  apiRouter.use('/', buildCollectionHandlers(true));

  const rootRouter = buildCollectionHandlers(false);

  return {
    dbPath: resolvedPath,
    collections: getCollectionNames,
    syncFromLiveStores,
    getSnapshot: () => ({ ...(db.data || {}) }),
    rootRouter,
    apiRouter
  };
}
