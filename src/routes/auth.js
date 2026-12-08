import { Router } from '../http/router.js';
import { requireUser } from '../http/guards.js';
import { DomainError } from '../domain/errors.js';

export function registerAuthRoutes(router, authService, rateLimiter) {
  if (!(router instanceof Router)) {
    throw new DomainError('VALIDATION', 'router must be a Router');
  }
  if (
    !authService ||
    typeof authService.signup !== 'function' ||
    typeof authService.login !== 'function' ||
    typeof authService.getCurrentUser !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'authService is required');
  }

  router.post('/api/auth/signup', async ({ body }) => ({
    statusCode: 201,
    body: await authService.signup(body),
  }));
  router.post('/api/auth/login', async ({ request, body }) => {
    rateLimiter?.assertLoginAllowed(request);
    try {
      return {
        statusCode: 200,
        body: await authService.login(body),
      };
    } catch (error) {
      if (error?.code === 'INVALID_CREDENTIALS') {
        rateLimiter?.recordLoginFailure(request);
      }
      throw error;
    }
  });
  router.get('/api/auth/me', async ({ request }) => ({
    user: await authService.getCurrentUser(requireUser(request).sub),
  }));
  return router;
}
