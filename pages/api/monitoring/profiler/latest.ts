import type { NextApiRequest, NextApiResponse } from 'next';

import { findLatestProfilerOutputDir } from '@/utils/server/profilerArtifacts';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const result = await findLatestProfilerOutputDir();
    return res.status(200).json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to resolve profiler output directory.';
    return res.status(500).json({ error: message });
  }
}
