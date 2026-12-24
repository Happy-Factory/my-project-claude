/**
 * @jest-environment node
 */
import request from 'supertest';
import { createApp } from '../../../src/server/app';
import { createAuthService } from '../../../src/server/services/auth-service';
import { createTokenService } from '../../../src/server/services/token-service';
import {
  createFakeEntryRepository,
  createFakeRefreshTokenRepository,
  createFakeUserRepository,
  TEST_USER,
} from '../fakes';

const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_SEC = 30 * 24 * 3600;
const JWT_SECRET = 'test-secret-that-is-at-least-32-bytes-long!!';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';

const buildApp = (users = createFakeUserRepository([TEST_USER])) => {
  const tokenService = createTokenService({ secret: JWT_SECRET, accessTtlSec: ACCESS_TTL_SEC });
  const authService = createAuthService({
    users,
    refreshTokens: createFakeRefreshTokenRepository(),
    tokenService,
    refreshTtlSec: REFRESH_TTL_SEC,
  });
  const entries = createFakeEntryRepository();
  const app = createApp({
    authService,
    tokenService,
    users,
    entries,
    accessTtlSec: ACCESS_TTL_SEC,
    refreshTtlSec: REFRESH_TTL_SEC,
  });
  return { app, entries, tokenService };
};

const bearerFor = async (tokenService: ReturnType<typeof buildApp>['tokenService']) =>
  `Bearer ${await tokenService.issueAccessToken(TEST_USER.id)}`;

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
      const { app, entries, tokenService } = buildApp(createFakeUserRepository([]));

      const res = await request(app)
        .post('/api/v1/entries')
        .set('Authorization', await bearerFor(tokenService))
        .send({ project_id: PROJECT_ID, duration: 60 });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(entries.rows).toHaveLength(0);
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
