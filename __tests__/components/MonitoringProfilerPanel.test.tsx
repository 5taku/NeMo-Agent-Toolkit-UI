import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

import { MonitoringProfilerPanel } from '@/components/AppNavigation/MonitoringProfilerPanel';

describe('MonitoringProfilerPanel', () => {
  beforeEach(() => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [
              {
                name: 'standardized_data_all.csv',
                path: '/tmp/profile-job/standardized_data_all.csv',
                updatedAt: '2026-05-22T01:00:00.000Z',
                updatedAtMs: 1,
              },
            ],
          },
          searchRoots: ['/tmp'],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [],
          },
          csvAvailable: true,
          kpis: [
            {
              key: 'avg_ttft_ms',
              label: 'Avg TTFT',
              description: 'LLM call 평균 time-to-first-token',
              unit: 'ms',
              value: 123.45,
              source: 'standardized_data_all.csv',
            },
            {
              key: 'avg_itl_ms',
              label: 'Avg ITL',
              description: 'LLM call 평균 inter-token latency',
              unit: 'ms',
              value: 22.1,
              source: 'standardized_data_all.csv',
            },
            {
              key: 'avg_duration_ms',
              label: 'Avg Duration',
              description: 'LLM call 평균 실행 시간',
              unit: 'ms',
              value: 456.78,
              source: 'standardized_data_all.csv',
            },
            {
              key: 'avg_tokens_per_sec',
              label: 'Avg TPS',
              description: 'LLM call 평균 tokens per second',
              unit: 'tok/s',
              value: 19.87,
              source: 'standardized_data_all.csv',
            },
            {
              key: 'total_llm_calls',
              label: 'Total LLM Calls',
              description: '프로파일된 전체 LLM 호출 수',
              unit: 'count',
              value: 12,
              source: 'standardized_data_all.csv',
            },
            {
              key: 'total_workflow_runs',
              label: 'Total Workflow Runs',
              description: '프로파일된 전체 workflow 실행 수',
              unit: 'count',
              value: 4,
              source: 'standardized_data_all.csv',
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [],
          },
          csvAvailable: true,
          rows: [
            {
              stepName: 'planner_agent',
              llmName: 'private-gemma-31b',
              calls: 6,
              workflowRuns: 4,
              avgDurationMs: 245.67,
              p90DurationMs: 410.12,
              avgCompletionTokens: 182.5,
              avgTotalTokens: 501.25,
              avgTokensPerSec: 27.2,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [],
          },
          metricsAvailable: true,
          fallbackUsed: false,
          overallMaxConcurrency: 3,
          criticalPathHint:
            'planner_agent is the strongest nested critical-path candidate in the latest profiler run.',
          topBottlenecks: [
            {
              name: 'planner_agent',
              operationType: 'LLM',
              avgDurationMs: 455.2,
              p95DurationMs: null,
              bottleneckScore: 0.912,
              concurrency: 2.5,
              source: 'nested_stack_analysis',
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [],
          },
          metricsAvailable: true,
          fallbackUsed: false,
          spikeThreshold: 3,
          p50Concurrency: 1,
          p90Concurrency: 2,
          p95Concurrency: 3,
          p99Concurrency: 4,
          spikeCount: 2,
          avgPromptTokensInSpikes: 120,
          avgTotalTokensInSpikes: 510,
          spikeIntervals: [
            {
              startTimeSec: 2.5,
              endTimeSec: 2.9,
              concurrency: 3,
              activeUuids: ['uuid-1', 'uuid-2', 'uuid-3'],
            },
          ],
          averageLatencyByConcurrency: [
            {
              concurrency: 1,
              avgDurationMs: 180,
            },
            {
              concurrency: 3,
              avgDurationMs: 420,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          found: true,
          latestOutputDir: {
            path: '/tmp/profile-job',
            relativePath: '.tmp/profile-job',
            updatedAt: '2026-05-22T01:00:00.000Z',
            updatedAtMs: 1,
            artifactFiles: [],
          },
          metricsAvailable: true,
          cards: [
            {
              label: 'Workflow Runtime P95',
              value: 6.2,
              unit: 's',
              description: 'workflow runtime confidence interval의 p95 추정치',
            },
            {
              label: 'LLM Latency P95',
              value: 2.4,
              unit: 's',
              description: 'LLM latency confidence interval의 p95 추정치',
            },
            {
              label: 'Throughput P95',
              value: 14.8,
              unit: 'tok/s',
              description: 'throughput confidence interval의 p95 추정치',
            },
          ],
          workflowRuntimeForecast: {
            p90: 5.1,
            p95: 6.2,
            p99: 7.8,
          },
          prefixHints: [
            {
              group: 'langchain-private-gemma-31b',
              totalCalls: 10,
              prefix: 'System: You are a concise assistant...',
              prefixLength: 37,
              callsCount: 7,
              callsPercentage: 70,
            },
          ],
          tokenUniquenessHints: [
            {
              llmName: 'private-gemma-31b',
              p90: 4,
              p95: 5,
              p99: 6,
            },
          ],
          recommendedActions: [
            'Prompt caching candidate: langchain-private-gemma-31b has a shared prefix reused in 70% of calls.',
          ],
        }),
      }) as jest.Mock;
  });

  test('renders KPI cards from profiler summary and discovery info', async () => {
    render(<MonitoringProfilerPanel />);

    await waitFor(() => {
      expect(screen.getByText('123.45 ms')).toBeInTheDocument();
    });

    expect(screen.getByText('Avg TTFT')).toBeInTheDocument();
    expect(screen.getByText('19.87 tok/s')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getAllByText('planner_agent')).toHaveLength(2);
    expect(screen.getByText('245.67 ms')).toBeInTheDocument();
    expect(screen.getAllByText('private-gemma-31b').length).toBeGreaterThan(0);
    expect(screen.getByText('Bottleneck Summary')).toBeInTheDocument();
    expect(screen.getByText('Concurrency Spike Summary')).toBeInTheDocument();
    expect(screen.getByText('Optimization Hints')).toBeInTheDocument();
    expect(
      screen.getByText(
        'planner_agent is the strongest nested critical-path candidate in the latest profiler run.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('0.912')).toBeInTheDocument();
    expect(screen.getByText('threshold 3')).toBeInTheDocument();
    expect(screen.getByText('Spike 1')).toBeInTheDocument();
    expect(screen.getByText('Concurrency 3')).toBeInTheDocument();
    expect(screen.getByText('Workflow Runtime P95')).toBeInTheDocument();
    expect(screen.getByText('System: You are a concise assistant...')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Prompt caching candidate: langchain-private-gemma-31b has a shared prefix reused in 70% of calls.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Raw Artifacts')).toBeInTheDocument();
    expect(screen.getByText('Standardized CSV')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Raw' }),
    ).toHaveAttribute(
      'href',
      '/api/monitoring/profiler/artifact?name=standardized_data_all.csv',
    );
    expect(screen.getAllByText('.tmp/profile-job').length).toBeGreaterThan(0);
    expect(screen.getByText('standardized_data_all.csv')).toBeInTheDocument();
    expect(screen.getByText('Latest NAT profiler artifact overview')).toBeInTheDocument();
    expect(screen.getByText('Refresh profiler data')).toBeInTheDocument();
  });
});
