import test from 'node:test';
import assert from 'node:assert/strict';
import { isServerlessRuntime, normalizeNetlifyApiPath } from './netlifyUtils.ts';
import { handler } from '../../netlify/functions/api.ts';

test('normalizeNetlifyApiPath maps Netlify function paths and API paths cleanly', () => {
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api'), '/api');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/'), '/api');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/auth/login'), '/api/auth/login');
  assert.equal(
    normalizeNetlifyApiPath('/.netlify/functions/api/state?view=summary'),
    '/api/state?view=summary'
  );
  assert.equal(normalizeNetlifyApiPath('/api/public/school'), '/api/public/school');
  assert.equal(normalizeNetlifyApiPath('/health', true), '/api/health');
  assert.equal(normalizeNetlifyApiPath('/', true), '/api');
  assert.equal(normalizeNetlifyApiPath('/', false), '/');
});

test('isServerlessRuntime detects Netlify and AWS Lambda environments', () => {
  assert.equal(isServerlessRuntime({}), false);
  assert.equal(isServerlessRuntime({ NETLIFY: 'true' }), true);
  assert.equal(isServerlessRuntime({ AWS_LAMBDA_FUNCTION_NAME: 'api' }), true);
  assert.equal(isServerlessRuntime({ LAMBDA_TASK_ROOT: '/var/task' }), true);
  assert.equal(isServerlessRuntime({ NETLIFY_LOCAL: 'true' }), true);
});

test('Netlify Function handler serves /api/health, /api/public/school, and JSON 404 without binding port 3000', async () => {
  const healthRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/.netlify/functions/api/health',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(healthRes.statusCode, 200);
  const healthJson = JSON.parse(healthRes.body) as { ok: boolean; service: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.service, 'SIAK AL IKHLASH');

  const schoolRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/api/public/school',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(schoolRes.statusCode, 200);
  const schoolJson = JSON.parse(schoolRes.body) as {
    schoolProfile?: { name?: string };
    demoMode?: boolean;
  };
  assert.ok(schoolJson.schoolProfile?.name);
  assert.equal(typeof schoolJson.demoMode, 'boolean');

  const notFoundRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/.netlify/functions/api/endpoint-yang-tidak-ada',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(notFoundRes.statusCode, 404);
  const notFoundJson = JSON.parse(notFoundRes.body) as { error?: string };
  assert.ok(notFoundJson.error);
});
