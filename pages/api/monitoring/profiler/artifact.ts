import fs from 'node:fs/promises';

import type { NextApiRequest, NextApiResponse } from 'next';

import { resolveLatestProfilerArtifact } from '@/utils/server/profilerArtifactAccess';

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse,
) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed' });
  }

  const artifactName = Array.isArray(request.query.name)
    ? request.query.name[0]
    : request.query.name;

  if (!artifactName) {
    return response.status(400).json({ error: 'Artifact name is required.' });
  }

  try {
    const artifact = await resolveLatestProfilerArtifact(artifactName);

    if (!artifact) {
      return response.status(404).json({ error: 'Artifact not found.' });
    }

    const fileContent = await fs.readFile(artifact.path);
    response.setHeader('Content-Type', artifact.contentType);
    response.setHeader(
      'Content-Disposition',
      `inline; filename="${artifact.name}"`,
    );
    return response.status(200).send(fileContent);
  } catch (error) {
    return response.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Failed to load profiler artifact.',
    });
  }
}
