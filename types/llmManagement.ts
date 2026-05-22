export interface ManagedLlmConfig {
  id: string;
  provider: 'openai';
  apiType: 'chat_completion' | 'responses';
  baseUrl: string;
  apiKey: string;
  modelName: string;
  temperature: number;
}

export interface LlmManagementState {
  configPath: string;
  selectedLlmId: string;
  llms: ManagedLlmConfig[];
}

export interface LlmConnectionTestResult {
  ok: boolean;
  status: number;
  message: string;
  preview?: string;
}
