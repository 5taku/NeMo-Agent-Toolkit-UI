import path from 'node:path';

import { findLatestProfilerOutputDir } from '@/utils/server/profilerArtifacts';

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
};

export interface ResolvedProfilerArtifact {
  name: string;
  path: string;
  contentType: string;
}

export async function resolveLatestProfilerArtifact(
  artifactName: string,
): Promise<ResolvedProfilerArtifact | null> {
  const latest = await findLatestProfilerOutputDir();
  const latestOutputDir = latest.latestOutputDir;

  if (!latest.found || !latestOutputDir) {
    return null;
  }

  const artifact = latestOutputDir.artifactFiles.find(
    (file) => file.name === artifactName,
  );

  if (!artifact) {
    return null;
  }

  return {
    name: artifact.name,
    path: artifact.path,
    contentType:
      CONTENT_TYPE_BY_EXTENSION[path.extname(artifact.path).toLowerCase()] ||
      'application/octet-stream',
  };
}
