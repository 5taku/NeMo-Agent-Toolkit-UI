import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { resolvePhoenixTokenUsage } from '@/pages/api/observability/phoenix-token-usage';

describe('resolvePhoenixTokenUsage', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      PHOENIX_BASE_URL: 'http://localhost:6006',
      PHOENIX_PROJECT_NAME: 'nemo_internal_llm',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  test('returns token usage mapped by trace id from the traces endpoint', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'application/json',
        },
        text: async () =>
          JSON.stringify({
            data: [{ name: 'nemo_internal_llm' }],
          }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'application/json',
        },
        text: async () =>
          JSON.stringify({
            data: [
              {
                trace_id: 'trace-1',
                token_count_prompt: 10,
                token_count_completion: 20,
                token_count_total: 30,
              },
            ],
          }),
      } as unknown as Response);

    const result = await resolvePhoenixTokenUsage(['trace-1']);

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:6006/v1/projects',
      expect.objectContaining({
        method: 'GET',
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:6006/v1/projects/nemo_internal_llm/traces?limit=200',
      expect.objectContaining({
        method: 'GET',
      }),
    );
    expect(result.tokenUsageByTraceId['trace-1']).toEqual({
      promptTokens: 10,
      completionTokens: 20,
      totalTokens: 30,
      projectName: 'nemo_internal_llm',
    });
    expect(result.phoenixAvailable).toBe(true);
  });

  test('falls back to spans and estimates tokens when the traces endpoint is unavailable', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'application/json',
        },
        text: async () =>
          JSON.stringify({
            data: [{ name: 'test_nemo' }],
          }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'text/html; charset=utf-8',
        },
        text: async () => '<!DOCTYPE html><html></html>',
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'application/json',
        },
        text: async () =>
          JSON.stringify({
            data: [],
          }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'text/html; charset=utf-8',
        },
        text: async () => '<!DOCTYPE html><html></html>',
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => 'application/json',
        },
        text: async () =>
          JSON.stringify({
            data: [
              {
                context: {
                  trace_id: 'trace-fallback',
                },
                attributes: {
                  'input.value':
                    '{"messages":[{"role":"user","content":[{"type":"text","text":"hello phoenix"}]}]}',
                  'output.value':
                    '[{"choices":[{"delta":{"content":"estimated tokens"}}]}]',
                },
              },
            ],
          }),
      } as unknown as Response);

    const result = await resolvePhoenixTokenUsage(['trace-fallback']);

    expect(result.phoenixAvailable).toBe(true);
    expect(result.tokenUsageByTraceId['trace-fallback']).toMatchObject({
      isEstimated: true,
      projectName: 'test_nemo',
    });
    expect(result.tokenUsageByTraceId['trace-fallback'].totalTokens).toBeGreaterThan(0);
  });
});
