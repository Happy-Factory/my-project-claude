/**
 * @jest-environment node
 */
import request from 'supertest';
import { createApp } from '../../../src/server/app';
import { createAuthService } from '../../../src/server/services/auth-service';
import { createOrderService } from '../../../src/server/services/order-service';
import { createTokenService } from '../../../src/server/services/token-service';
import type { ProjectRecord } from '../../../src/server/repositories/types';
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
const UNKNOWN_PROJECT_ID = '44444444-4444-4444-8444-444444444444';

interface BuildAppOptions {
  projects?: ProjectRecord[];
  inUse?: string[];
}

const buildApp = ({
  projects = [{ id: PROJECT_ID, createdById: TEST_USER.id }],
  inUse = [],
}: BuildAppOptions = {}) => {
  const users = createFakeUserRepository([TEST_USER]);
  const tokenService = createTokenService({ secret: JWT_SECRET, accessTtlSec: ACCESS_TTL_SEC });
  const projectRepository = createFakeProjectRepository(projects, inUse);
  const app = createApp({
    authService: createAuthService({
      users,
      refreshTokens: createFakeRefreshTokenRepository(),
      tokenService,
      refreshTtlSec: REFRESH_TTL_SEC,
    }),
    tokenService,
    users,
    entries: createFakeEntryRepository([TEST_USER]),
    projects: projectRepository,
    orderService: createOrderService({ orders: createFakeOrderRepository() }),
    accessTtlSec: ACCESS_TTL_SEC,
    refreshTtlSec: REFRESH_TTL_SEC,
  });
  return { app, projectRepository, tokenService };
};

const bearerFor = async (
  tokenService: ReturnType<typeof buildApp>['tokenService'],
  userId: string = TEST_USER.id,
) => `Bearer ${await tokenService.issueAccessToken(userId)}`;

const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';

describe('projects API', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('DELETE /api/v1/projects/:projectId', () => {
    it('deletes a project with no recorded time and returns its id in the envelope', async () => {
      const { app, projectRepository, tokenService } = buildApp();

      const res = await request(app)
        .delete(`/api/v1/projects/${PROJECT_ID}`)
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, data: { id: PROJECT_ID }, version: '1.0' });
      expect(projectRepository.rows).toHaveLength(0);
    });

    it('returns 403 FORBIDDEN for a user who did not create the project, and keeps it', async () => {
      const { app, projectRepository, tokenService } = buildApp();

      const res = await request(app)
        .delete(`/api/v1/projects/${PROJECT_ID}`)
        .set('Authorization', await bearerFor(tokenService, OTHER_USER_ID));

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(projectRepository.rows).toHaveLength(1);
    });

    it('returns 403 for a project whose creator account no longer exists', async () => {
      const { app, projectRepository, tokenService } = buildApp({
        projects: [{ id: PROJECT_ID, createdById: null }],
      });

      const res = await request(app)
        .delete(`/api/v1/projects/${PROJECT_ID}`)
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(403);
      expect(projectRepository.rows).toHaveLength(1);
    });

    it('returns 404 NOT_FOUND for a project that does not exist', async () => {
      const { app, tokenService } = buildApp();

      const res = await request(app)
        .delete(`/api/v1/projects/${UNKNOWN_PROJECT_ID}`)
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 409 CONFLICT and keeps the project when time is recorded against it', async () => {
      const { app, projectRepository, tokenService } = buildApp({ inUse: [PROJECT_ID] });

      const res = await request(app)
        .delete(`/api/v1/projects/${PROJECT_ID}`)
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
      expect(projectRepository.rows).toHaveLength(1);
    });

    it('returns 400 VALIDATION_ERROR when the project id is not a UUID', async () => {
      const { app, projectRepository, tokenService } = buildApp();

      const res = await request(app)
        .delete('/api/v1/projects/not-a-uuid')
        .set('Authorization', await bearerFor(tokenService));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toHaveProperty('projectId');
      expect(projectRepository.rows).toHaveLength(1);
    });

    it('returns 401 without an access token and deletes nothing', async () => {
      const { app, projectRepository } = buildApp();

      const res = await request(app).delete(`/api/v1/projects/${PROJECT_ID}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(projectRepository.rows).toHaveLength(1);
    });
  });
});
