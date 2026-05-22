export type ManagedMcpTransport = 'streamable-http' | 'sse' | 'stdio';

export interface ManagedAgentMcpConfig {
  transport: ManagedMcpTransport;
  url: string;
  command: string;
  argsText: string;
  authProvider: string;
  customHeadersText: string;
}

export interface ManagedAgentConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  llmName: string;
  mcpEnabled: boolean;
  mcp: ManagedAgentMcpConfig;
}

export interface AgentManagementState {
  configPath: string;
  selectedAgentId: string;
  agents: ManagedAgentConfig[];
}

export interface AgentConnectionTestResult {
  ok: boolean;
  status: number;
  message: string;
  preview?: string;
  latencyMs?: number;
}
