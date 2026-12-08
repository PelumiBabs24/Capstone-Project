import { DomainError } from '../domain/errors.js';

function splitPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new DomainError('VALIDATION', 'Route paths must be absolute paths');
  }
  return path.split('/').filter(Boolean);
}

export class Router {
  #routes = [];

  get routes() {
    return this.#routes.map(({ method, path }) => ({ method, path }));
  }

  add(method, path, handler) {
    if (typeof method !== 'string' || method.trim() === '') {
      throw new DomainError('VALIDATION', 'Route method is required');
    }
    if (typeof handler !== 'function') {
      throw new DomainError('VALIDATION', 'Route handler must be a function');
    }

    const normalizedMethod = method.toUpperCase();
    const segments = splitPath(path);
    if (this.#routes.some((route) => route.method === normalizedMethod && route.path === path)) {
      throw new DomainError('VALIDATION', `Route already registered: ${normalizedMethod} ${path}`);
    }
    this.#routes.push({ method: normalizedMethod, path, segments, handler });
    return this;
  }

  get(path, handler) {
    return this.add('GET', path, handler);
  }

  post(path, handler) {
    return this.add('POST', path, handler);
  }

  delete(path, handler) {
    return this.add('DELETE', path, handler);
  }

  hasRoute(method, path) {
    return this.#routes.some(
      (route) => route.method === method.toUpperCase() && route.path === path,
    );
  }

  match(method, path) {
    if (typeof method !== 'string' || typeof path !== 'string') return undefined;
    let pathname;
    try {
      pathname = new URL(path, 'http://localhost').pathname;
    } catch {
      return undefined;
    }
    const requestSegments = pathname.split('/').filter(Boolean);

    for (const route of this.#routes) {
      if (route.method !== method.toUpperCase() || route.segments.length !== requestSegments.length) {
        continue;
      }

      const params = {};
      let matches = true;
      for (let index = 0; index < route.segments.length; index += 1) {
        const expected = route.segments[index];
        const actual = requestSegments[index];
        if (expected.startsWith(':')) {
          try {
            params[expected.slice(1)] = decodeURIComponent(actual);
          } catch {
            matches = false;
            break;
          }
        } else if (expected !== actual) {
          matches = false;
          break;
        }
      }
      if (matches) return { handler: route.handler, params };
    }

    return undefined;
  }
}

export function createRouter() {
  return new Router();
}
