import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ERROR_CODES, type DeletedProjectData } from '../../api/contract';
import { AppError } from '../http/errors';
import { ok } from '../http/response';
import { parseParams } from '../http/validate';
import type { AuthLocals } from '../middleware/require-auth';
import { ProjectInUseError, type ProjectRepository } from '../repositories/types';

const projectParamsSchema = z.object({ projectId: z.uuid() });

export interface ProjectsControllerDeps {
  projects: ProjectRepository;
  authenticate: RequestHandler;
}

export const createProjectsRouter = ({
  projects,
  authenticate,
}: ProjectsControllerDeps): Router => {
  const router = Router();

  router.delete('/projects/:projectId', authenticate, async (req, res) => {
    const { userId } = res.locals as AuthLocals;
    const { projectId } = parseParams(projectParamsSchema, req.params);
    const project = await projects.findById(projectId);
    if (!project) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Project not found');
    if (project.createdById !== userId)
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only the creator can delete this project');
    // Checked again inside the delete, so a project that vanished in between is still a 404.
    const removed = await projects.delete(projectId, userId).catch((error: unknown) => {
      if (error instanceof ProjectInUseError)
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'Project has time recorded against it and cannot be deleted',
        );
      throw error;
    });
    if (!removed) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Project not found');
    const data: DeletedProjectData = { id: projectId };
    res.status(200).json(ok(data));
  });

  return router;
};
