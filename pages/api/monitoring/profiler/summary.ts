import type { NextApiRequest, NextApiResponse } from 'next';

import { resolveProfilerSummary } from '@/utils/server/profilerSummary';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const summary = await resolveProfilerSummary();
    return res.status(200).json(summary);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to resolve profiler summary.';
    return res.status(500).json({ error: message });
  }
}
