import serverless from 'serverless-http';
import { connectLambda } from '@netlify/blobs';
import { createApiApp } from '../../server.ts';

const app = createApiApp({ isServerless: true });
const serverlessHandler = serverless(app);

export const handler = async (
  event: Record<string, unknown>,
  context: Record<string, unknown>
) => {
  if (typeof event?.blobs === 'string' && event.blobs.length > 0) {
    connectLambda(event as unknown as Parameters<typeof connectLambda>[0]);
  }
  return serverlessHandler(event, context);
};
