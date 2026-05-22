import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { LlmManagementState } from '@/types/llmManagement';
import {
  readLlmManagementState,
  testLlmConnection,
  writeLlmManagementState,
} from '@/utils/server/llmConfig';

const SAMPLE_CONFIG = `general:
  telemetry:
    tracing:
      phoenix:
        _type: phoenix
        endpoint: http://localhost:6006/v1/traces
        project: nemo_internal_llm

functions:
  current_datetime:
    _type: current_datetime

llms:
  openai_llm:
    _type: openai
    api_type: "chat_completion"
    base_url: http://example.com/v1
    api_key: api.key.empty
    model_name: gemma-4-31b-it
    temperature: 0.1
    default_headers:
      Authorization: ""

workflow:
  _type: react_agent
  tool_names: [current_datetime]
  llm_name: openai_llm
`;

const GATEWAY_CONFIG = `llms:
  private_gateway_llm:
    _type: openai
    api_type: "chat_completion"
    base_url: \${LITELLM_PROXY_BASE_URL:-http://127.0.0.1:4000}
    api_key: \${LITELLM_MASTER_KEY:-sk-litellm-dev}
    model_name: private-gemma-31b
    temperature: 0.1
  public_gateway_llm:
    _type: openai
    api_type: "chat_completion"
    base_url: \${LITELLM_PROXY_BASE_URL:-http://127.0.0.1:4000}
    api_key: \${LITELLM_MASTER_KEY:-sk-litellm-dev}
    model_name: public-gpt-4o-mini
    temperature: 0.1

workflow:
  _type: react_agent
  llm_name: private_gateway_llm
`;

describe('llm config manager', () => {
  const originalFetch = global.fetch;
  const originalOpenAiApiKey = process.env.OPENAI_API_KEY;
  const originalHttpProxy = process.env.HTTP_PROXY;
  const originalHttpsProxy = process.env.HTTPS_PROXY;
  const originalNoProxy = process.env.NO_PROXY;

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.OPENAI_API_KEY = originalOpenAiApiKey;
    process.env.HTTP_PROXY = originalHttpProxy;
    process.env.HTTPS_PROXY = originalHttpsProxy;
    process.env.NO_PROXY = originalNoProxy;
    jest.restoreAllMocks();
  });

  it('reads openai llm entries and selected workflow llm', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-config-read-'));
    const configPath = path.join(tempDir, 'config.yml');
    await fs.writeFile(configPath, SAMPLE_CONFIG, 'utf8');

    const state = await readLlmManagementState(configPath);

    expect(state.selectedLlmId).toBe('openai_llm');
    expect(state.llms).toHaveLength(1);
    expect(state.llms[0]).toMatchObject({
      id: 'openai_llm',
      provider: 'openai',
      apiType: 'chat_completion',
      baseUrl: 'http://example.com/v1',
      modelName: 'gemma-4-31b-it',
      temperature: 0.1,
    });
  });

  it('writes llm entries back into config and updates selected llm', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-config-write-'));
    const configPath = path.join(tempDir, 'config.yml');
    await fs.writeFile(configPath, SAMPLE_CONFIG, 'utf8');

    const nextState: LlmManagementState = {
      configPath,
      selectedLlmId: 'fallback_llm',
      llms: [
        {
          id: 'openai_llm',
          provider: 'openai',
          apiType: 'chat_completion',
          baseUrl: 'http://primary.example/v1',
          apiKey: 'primary-key',
          modelName: 'primary-model',
          temperature: 0.2,
        },
        {
          id: 'fallback_llm',
          provider: 'openai',
          apiType: 'responses',
          baseUrl: 'http://fallback.example/v1',
          apiKey: 'fallback-key',
          modelName: 'fallback-model',
          temperature: 0.3,
        },
      ],
    };

    await writeLlmManagementState(nextState, configPath);

    const writtenContent = await fs.readFile(configPath, 'utf8');

    expect(writtenContent).toContain('llm_name: fallback_llm');
    expect(writtenContent).toContain('  fallback_llm:');
    expect(writtenContent).toContain('    api_type: "responses"');
    expect(writtenContent).toContain('    model_name: "fallback-model"');
    expect(writtenContent).toContain('    temperature: 0.3');
  });

  it('reads gateway-style openai entries that use env placeholders and defaults', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-config-gateway-'));
    const configPath = path.join(tempDir, 'config.yml');
    await fs.writeFile(configPath, GATEWAY_CONFIG, 'utf8');

    const state = await readLlmManagementState(configPath);

    expect(state.selectedLlmId).toBe('private_gateway_llm');
    expect(state.llms).toHaveLength(2);
    expect(state.llms[0]).toMatchObject({
      id: 'private_gateway_llm',
      baseUrl: '${LITELLM_PROXY_BASE_URL:-http://127.0.0.1:4000}',
      apiKey: '${LITELLM_MASTER_KEY:-sk-litellm-dev}',
      modelName: 'private-gemma-31b',
    });
    expect(state.llms[1]).toMatchObject({
      id: 'public_gateway_llm',
      modelName: 'public-gpt-4o-mini',
    });
  });

  it('resolves ${VAR} api keys from the server environment during connection tests', async () => {
    process.env.OPENAI_API_KEY = 'resolved-test-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({ choices: [{ message: { content: 'OK' } }] })),
    }) as typeof global.fetch;

    const result = await testLlmConnection({
      id: 'openrouter_llm',
      provider: 'openai',
      apiType: 'chat_completion',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: '${OPENAI_API_KEY}',
      modelName: 'gpt-4o-mini',
      temperature: 0.1,
    });

    expect(result.ok).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer resolved-test-key',
        }),
      }),
    );
  });

  it('returns proxy-aware diagnostics when the upstream request fails before getting a response', async () => {
    process.env.HTTP_PROXY = 'http://proxy.internal:8080';
    process.env.HTTPS_PROXY = 'http://proxy.internal:8080';
    process.env.NO_PROXY = 'localhost,127.0.0.1';
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as typeof global.fetch;

    const result = await testLlmConnection({
      id: 'openrouter_llm',
      provider: 'openai',
      apiType: 'chat_completion',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'literal-test-key',
      modelName: 'gpt-4o-mini',
      temperature: 0.1,
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(502);
    expect(result.preview).toContain('HTTP_PROXY=http://proxy.internal:8080');
    expect(result.preview).toContain('HTTPS_PROXY=http://proxy.internal:8080');
    expect(result.preview).toContain('Error: fetch failed');
  });
});
