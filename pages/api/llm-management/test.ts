import type { NextApiRequest, NextApiResponse } from 'next';

import { USER_ROLE_COOKIE_NAME } from '@/constants';
import type { ManagedLlmConfig } from '@/types/llmManagement';
import { testLlmConnection } from '@/utils/server/llmConfig';

function getCookieValue(req: NextApiRequest, cookieName: string) {
  const rawCookie = req.headers.cookie;
  if (!rawCookie) {
    return '';
  }

  const cookie = rawCookie
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${cookieName}=`));

  return cookie ? decodeURIComponent(cookie.split('=').slice(1).join('=')) : '';
}

function ensureAdmin(req: NextApiRequest, res: NextApiResponse) {
  const role = getCookieValue(req, USER_ROLE_COOKIE_NAME);
  if (role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return false;
  }

  return true;
}

function isManagedLlmConfig(body: unknown): body is ManagedLlmConfig {
  if (!body || typeof body !== 'object') {
    return false;
  }

  const candidate = body as Partial<ManagedLlmConfig>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.baseUrl === 'string' &&
    typeof candidate.modelName === 'string' &&
    typeof candidate.apiKey === 'string' &&
    typeof candidate.temperature === 'number'
  );
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!ensureAdmin(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!isManagedLlmConfig(req.body)) {
    return res.status(400).json({ error: 'Invalid LLM test payload.' });
  }

  try {
    const result = await testLlmConnection(req.body);
    return res.status(result.ok ? 200 : result.status || 502).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({
      ok: false,
      status: 500,
      message: 'Connection test failed.',
      preview: message,
    });
  }
}
