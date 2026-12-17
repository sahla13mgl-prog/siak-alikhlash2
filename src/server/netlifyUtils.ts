export function isServerlessRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.NETLIFY ||
      env.AWS_LAMBDA_FUNCTION_NAME ||
      env.LAMBDA_TASK_ROOT ||
      env.NETLIFY_LOCAL
  );
}

/**
 * Normalizes incoming Netlify Functions / redirect paths so Express `/api/*`
 * routes match reliably whether forwarded as:
 * - `/api/auth/login`
 * - `/.netlify/functions/api/auth/login`
 * - `/.netlify/functions/api`
 * - `/auth/login` (when invoked directly inside serverless function)
 */
export function normalizeNetlifyApiPath(rawUrl: string, forceApiPrefix = false): string {
  const input = rawUrl || '/';
  const qIndex = input.indexOf('?');
  const pathOnly = qIndex >= 0 ? input.slice(0, qIndex) : input;
  const query = qIndex >= 0 ? input.slice(qIndex) : '';

  const fnPrefix = '/.netlify/functions/api';
  if (pathOnly === fnPrefix || pathOnly === `${fnPrefix}/`) {
    return `/api${query}`;
  }
  if (pathOnly.startsWith(`${fnPrefix}/`)) {
    return `/api${pathOnly.slice(fnPrefix.length)}${query}`;
  }

  if (pathOnly === '/api' || pathOnly.startsWith('/api/')) {
    return `${pathOnly}${query}`;
  }

  if (forceApiPrefix) {
    const cleanPath = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
    return cleanPath === '/' ? `/api${query}` : `/api${cleanPath}${query}`;
  }

  return `${pathOnly}${query}`;
}
