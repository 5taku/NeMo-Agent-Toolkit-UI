import type { NextApiRequest, NextApiResponse } from 'next';

import { resolveProfilerOptimization } from '@/utils/server/profilerOptimization';

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse,
) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const payload = await resolveProfilerOptimization();
    return response.status(200).json(payload);
  } catch (error) {
    return response.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Failed to load profiler optimization hints.',
    });
  }
}
