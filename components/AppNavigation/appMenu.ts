import type { SimpleUserRole } from '@/utils/auth/simpleAuth';

export type MenuKey =
  | 'agent-management'
  | 'agent-management-mcp'
  | 'llm-management'
  | 'guardrail-management'
  | 'monitoring'
  | 'monitoring-chat-history'
  | 'monitoring-profiler'
  | 'monitoring-system-usage'
  | 'monitoring-execution-trace';

export function getDefaultAppMenu(role: SimpleUserRole): MenuKey {
  return role === 'admin' ? 'agent-management' : 'monitoring-chat-history';
}
