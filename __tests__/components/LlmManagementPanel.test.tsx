import { render, screen } from '@testing-library/react';

import { LlmManagementPanel } from '@/components/AppNavigation/LlmManagementPanel';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('LlmManagementPanel', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('renders friendly guidance for LiteLLM gateway placeholders', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        configPath: '/tmp/nat_litellm_gateway.config.yml',
        selectedLlmId: 'private_gateway_llm',
        llms: [
          {
            id: 'private_gateway_llm',
            provider: 'openai',
            apiType: 'chat_completion',
            baseUrl: '${LITELLM_PROXY_BASE_URL:-http://127.0.0.1:4000}',
            apiKey: '${LITELLM_MASTER_KEY:-sk-litellm-dev}',
            modelName: 'private-gemma-31b',
            temperature: 0.1,
          },
        ],
      }),
    }) as typeof global.fetch;

    render(<LlmManagementPanel />);

    expect(await screen.findByText('LiteLLM Gateway')).toBeInTheDocument();
    expect(screen.getByText('Private Route')).toBeInTheDocument();
    expect(screen.getByText('LiteLLM 게이트웨이 주소')).toBeInTheDocument();
    expect(
      screen.getByText('환경변수가 없으면 http://127.0.0.1:4000 값을 기본값으로 사용합니다.'),
    ).toBeInTheDocument();
    expect(screen.getByText('LiteLLM 게이트웨이 인증 키')).toBeInTheDocument();
    expect(
      screen.getByText('환경변수가 없으면 sk-litellm-dev 값을 기본값으로 사용합니다.'),
    ).toBeInTheDocument();
  });
});
