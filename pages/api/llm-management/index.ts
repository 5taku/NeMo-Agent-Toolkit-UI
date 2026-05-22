import type { NextApiRequest, NextApiResponse } from 'next';

import { USER_ROLE_COOKIE_NAME } from '@/constants';
import type { LlmManagementState } from '@/types/llmManagement';
import {
  getManagedConfigPath,
  readLlmManagementState,
  writeLlmManagementState,
} from '@/utils/server/llmConfig';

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

function isValidPayload(body: unknown): body is LlmManagementState {
  if (!body || typeof body !== 'object') {
    return false;
  }

  const payload = body as Partial<LlmManagementState>;
  return typeof payload.selectedLlmId === 'string' && Array.isArray(payload.llms);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!ensureAdmin(req, res)) {
    return;
  }

  try {
    if (req.method === 'GET') {
      const state = await readLlmManagementState();
      return res.status(200).json(state);
    }

    if (req.method === 'POST') {
      if (!isValidPayload(req.body)) {
        return res.status(400).json({ error: 'Invalid LLM management payload.' });
      }

      if (req.body.llms.length === 0) {
        return res.status(400).json({ error: 'At least one LLM entry is required.' });
      }

      const ids = req.body.llms.map((llm) => llm.id.trim());
      if (new Set(ids).size !== ids.length) {
        return res.status(400).json({ error: 'LLM IDs must be unique.' });
      }

      const savedState = await writeLlmManagementState({
        configPath: getManagedConfigPath(),
        selectedLlmId: req.body.selectedLlmId,
        llms: req.body.llms,
      });

      return res.status(200).json({
        ...savedState,
        message: 'Config saved. Restart NAT server to apply the selected LLM.',
      });
    }

    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: message });
  }
}
