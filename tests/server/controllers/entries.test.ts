/**
 * @jest-environment node
 */
import request from 'supertest';
import { createApp } from '../../../src/server/app';
import { createAuthService } from '../../../src/server/services/auth-service';
import { createOrderService } from '../../../src/server/services/order-service';
import type { ProjectRecord, UserRecord } from '../../../src/server/repositories/types';
import { createTokenService } from '../../../src/server/services/token-service';
import {
  createFakeEntryRepository,
  createFakeOrderRepository,
  createFakeProjectRepository,
  createFakeRefreshTokenRepository,
  createFakeUserRepository,
  TEST_USER,
} from '../fakes';

const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_SEC = 30 * 24 * 3600;
const JWT_SECRET = 'test-secret-that-is-at-least-32-bytes-long!!';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';

const OTHER_USER: UserRecord = {
  ...TEST_USER,
  id: '33333333-3333-4333-8333-333333333333',
  email: 'bob@example.com',
};

interface BuildAppOptions {
  users?: UserRecord[];
  projects?: ProjectRecord[];
  entryRateLimit?: { max: number; windowSec: number };
}

// The entries fake reads the same user list as the user repository, like the foreign key does.
const buildApp = ({
  users = [TEST_USER],
  projects = [{ id: PROJECT_ID, createdById: TEST_USER.id }],
  entryRateLimit,
}: BuildAppOptions = {}) => {
  const userRepository = createFakeUserRepository(users);
  const tokenService = createTokenService({ secret: JWT_SECRET, accessTtlSec: ACCESS_TTL_SEC });
  const authService = createAuthService({
    users: userRepository,
    refreshTokens: createFakeRefreshTokenRepository(),
    tokenService,
    refreshTtlSec: REFRESH_TTL_SEC,
  });
  const entries = createFakeEntryRepository(users);
  const app = createApp({
    authService,
    tokenService,
    users: userRepository,
    entries,
    projects: createFakeProjectRepository(projects),
    orderService: createOrderService({ orders: createFakeOrderRepository() }),
    accessTtlSec: ACCESS_TTL_SEC,
    refreshTtlSec: REFRESH_TTL_SEC,
    entryRateLimit,
  });
  return { app, entries, tokenService };
};

const bearerFor = async (
  tokenService: ReturnType<typeof buildApp>['tokenService'],
  userId: string = TEST_USER.id,
) => `Bearer ${await tokenService.issueAccessToken(userId)}`;

describe('time entries API', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('POST /api/v1/entries', () => {
    it('returns 201 with the entry id, project_id and duration in the standard envelope', async () => {
      const { app, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 1800 });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        success: true,
        data: { project_id: PROJECT_ID, duration: 1800 },
        version: '1.0',
      });
      expect(typeof res.body.data.id).toBe('string');
      expect(res.body.data.id).not.toBe('');
      expect(Date.parse(res.body.timestamp)).not.toBeNaN();
    });

    it('stores the entry under the authenticated user, not a user id from the body', async () => {
      const { app, entries, tokenService } = buildApp();

      await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 60, userId: 'someone-else' });

      expect(entries.rows).toHaveLength(1);
      expect(entries.rows[0]).toMatchObject({
        userId: TEST_USER.id,
        projectId: PROJECT_ID,
        duration: 60,
      });
    });

    it('returns 401 without an access token and stores nothing', async () => {
      const { app, entries } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .send({ project_id: PROJECT_ID, duration: 60 });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(entries.rows).toHaveLength(0);
    });

    it.each([
      ['project_id missing', { duration: 60 }, 'project_id'],
      ['project_id not a UUID', { project_id: 'not-a-uuid', duration: 60 }, 'project_id'],
      ['duration missing', { project_id: PROJECT_ID }, 'duration'],
      ['duration zero', { project_id: PROJECT_ID, duration: 0 }, 'duration'],
      ['duration negative', { project_id: PROJECT_ID, duration: -5 }, 'duration'],
      ['duration fractional', { project_id: PROJECT_ID, duration: 1.5 }, 'duration'],
      ['duration as string', { project_id: PROJECT_ID, duration: '60' }, 'duration'],
      ['duration over 24 hours', { project_id: PROJECT_ID, duration: 86401 }, 'duration'],
    ])('returns 400 with field details when %s', async (_label, body, field) => {
      const { app, entries, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toHaveProperty(field);
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 400 INVALID_JSON when the body is not valid JSON', async () => {
      const { app, entries, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .set('Content-Type', 'application/json')
        .send('{"project_id": ');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_JSON');
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 400 with both fields listed when the body is missing', async () => {
      const { app, entries, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toHaveProperty('project_id');
      expect(res.body.error.details).toHaveProperty('duration');
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 400 when duration is Infinity', async () => {
      // JSON has no Infinity literal, but 1e999 parses to Infinity.
      const { app, entries, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .set('Content-Type', 'application/json')
        .send(`{"project_id": "${PROJECT_ID}", "duration": 1e999}`);

      expect(res.status).toBe(400);
      expect(res.body.error.details).toHaveProperty('duration');
      expect(entries.rows).toHaveLength(0);
    });

    it.each([
      ['Basic scheme', 'Basic dXNlcjpwYXNz'],
      ['bare token without scheme', 'just-a-token'],
    ])('returns 401 for an Authorization header with %s', async (_label, header) => {
      const { app, entries } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', header)
        .send({ project_id: PROJECT_ID, duration: 60 });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 401 when the token is valid but the user no longer exists', async () => {
      const { app, entries, tokenService } = buildApp({ users: [] });

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 60 });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 400 naming project_id when the project does not exist, and stores nothing', async () => {
      const { app, entries, tokenService } = buildApp({ projects: [] });

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 60 });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toHaveProperty('project_id');
      expect(entries.rows).toHaveLength(0);
    });

    it('returns 429 once a user exceeds the entry rate limit, and stores nothing more', async () => {
      const { app, entries, tokenService } = buildApp({
        entryRateLimit: { max: 2, windowSec: 3600 },
      });
      const auth = await bearerFor(tokenService);
      const post = () =>
        request(app)
          .post('/api/v1/entries')
          .set('Authorization', auth)
          .send({ project_id: PROJECT_ID, duration: 60 });

      await post();
      await post();
      const res = await post();

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(res.headers['retry-after']).toBeDefined();
      expect(entries.rows).toHaveLength(2);
    });

    it('counts entry requests per user, so one user cannot use up another', async () => {
      const { app, tokenService } = buildApp({
        users: [TEST_USER, OTHER_USER],
        entryRateLimit: { max: 1, windowSec: 3600 },
      });
      const post = async (userId: string) =>
        request(app)
          .post('/api/v1/entries')
          .set('Authorization', await bearerFor(tokenService, userId))
          .send({ project_id: PROJECT_ID, duration: 60 });

      expect((await post(TEST_USER.id)).status).toBe(201);
      expect((await post(TEST_USER.id)).status).toBe(429);
      expect((await post(OTHER_USER.id)).status).toBe(201);
    });

    it('accepts the maximum duration of 24 hours', async () => {
      const { app, tokenService } = buildApp();

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 86400 });

      expect(res.status).toBe(201);
    });
  });
});
