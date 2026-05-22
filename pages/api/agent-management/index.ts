import type { NextApiRequest, NextApiResponse } from 'next';

import { USER_ROLE_COOKIE_NAME } from '@/constants';
import type { AgentManagementState } from '@/types/agentManagement';
import {
  getAgentRegistryPath,
  readAgentManagementState,
  writeAgentManagementState,
} from '@/utils/server/agentManagement';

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

function isValidPayload(body: unknown): body is AgentManagementState {
  if (!body || typeof body !== 'object') {
    return false;
  }

  const payload = body as Partial<AgentManagementState>;
  return typeof payload.selectedAgentId === 'string' && Array.isArray(payload.agents);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!ensureAdmin(req, res)) {
    return;
  }

  try {
    if (req.method === 'GET') {
      const state = await readAgentManagementState();
      return res.status(200).json(state);
    }

    if (req.method === 'POST') {
      if (!isValidPayload(req.body)) {
        return res.status(400).json({ error: 'Invalid agent management payload.' });
      }

      const ids = req.body.agents.map((agent) => String(agent.id || '').trim()).filter(Boolean);
      if (new Set(ids).size !== ids.length) {
        return res.status(400).json({ error: 'Agent IDs must be unique.' });
      }

      const savedState = await writeAgentManagementState(
        {
          configPath: getAgentRegistryPath(),
          selectedAgentId: req.body.selectedAgentId,
          agents: req.body.agents,
        },
      );

      return res.status(200).json({
        ...savedState,
        message: 'Agent registry saved. Runtime binding is prepared without restarting the current UI.',
      });
    }

    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: message });
  }
}
