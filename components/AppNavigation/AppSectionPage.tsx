'use client';

import {
  IconActivityHeartbeat,
  IconAdjustmentsAlt,
  IconBrandOpenai,
  IconHistory,
  IconPlugConnected,
  IconShieldCheck,
  IconUsersGroup,
} from '@tabler/icons-react';

import { LlmManagementPanel } from '@/components/AppNavigation/LlmManagementPanel';
import { AgentManagementPanel } from '@/components/AppNavigation/AgentManagementPanel';
import { MonitoringChatHistoryPanel } from '@/components/AppNavigation/MonitoringChatHistoryPanel';
import { MonitoringExecutionTracePanel } from '@/components/AppNavigation/MonitoringExecutionTracePanel';
import { MonitoringProfilerPanel } from '@/components/AppNavigation/MonitoringProfilerPanel';
import type { MenuKey } from '@/components/AppNavigation/appMenu';
import type { SimpleUserRole } from '@/utils/auth/simpleAuth';

interface PageDefinition {
  badge: string;
  title: string;
  description: string;
  icon: typeof IconUsersGroup;
  highlights: string[];
  sections: Array<{
    title: string;
    description: string;
  }>;
}

const pageDefinitions: Record<MenuKey, PageDefinition> = {
  'agent-management': {
    badge: 'Admin',
    title: 'Agent 관리',
    description: '에이전트 목록, 상태, 배포 구성을 관리하는 기본 화면입니다.',
    icon: IconUsersGroup,
    highlights: ['Agent 목록', '버전 정보', '상태 토글'],
    sections: [
      {
        title: 'Agent 현황',
        description: '등록된 Agent 목록과 활성 상태 표가 들어올 자리입니다.',
      },
      {
        title: '운영 액션',
        description: '생성, 수정, 비활성화 같은 액션 버튼 영역을 배치할 수 있습니다.',
      },
    ],
  },
  'agent-management-mcp': {
    badge: 'Admin',
    title: 'MCP 관리',
    description: 'MCP 서버 연결, 상태 점검, 권한 구성을 위한 기본 화면입니다.',
    icon: IconPlugConnected,
    highlights: ['연결 대상', '상태 확인', '접근 제어'],
    sections: [
      {
        title: '연결 목록',
        description: '등록된 MCP 엔드포인트와 연결 상태 테이블이 들어올 자리입니다.',
      },
      {
        title: '설정 패널',
        description: '새 MCP 등록, 편집, 테스트 버튼이 배치될 수 있습니다.',
      },
    ],
  },
  'llm-management': {
    badge: 'Admin',
    title: 'LLM 관리',
    description: '모델 등록, 기본 모델 지정, 제공자별 설정을 관리하는 화면입니다.',
    icon: IconBrandOpenai,
    highlights: ['모델 목록', '기본 모델', '연결 정책'],
    sections: [
      {
        title: '모델 카탈로그',
        description: '사용 가능한 LLM과 제공자 정보를 표 형태로 표시할 수 있습니다.',
      },
      {
        title: '정책 설정',
        description: '기본 모델, fallback, 사용 제한 정책이 들어올 자리입니다.',
      },
    ],
  },
  'guardrail-management': {
    badge: 'Admin',
    title: '가드레일 관리',
    description: '콘텐츠 정책, 차단 규칙, 예외 정책을 관리하는 기본 화면입니다.',
    icon: IconShieldCheck,
    highlights: ['정책 목록', '차단 규칙', '예외 처리'],
    sections: [
      {
        title: '정책 목록',
        description: '가드레일 규칙 테이블과 정책 버전 정보를 배치할 수 있습니다.',
      },
      {
        title: '테스트 영역',
        description: '정책 미리보기나 샘플 검증 영역이 들어올 자리입니다.',
      },
    ],
  },
  monitoring: {
    badge: 'Admin',
    title: 'Monitoring',
    description: '운영 지표를 요약해서 보여주는 모니터링 허브 화면입니다.',
    icon: IconActivityHeartbeat,
    highlights: ['요약 지표', '이상 징후', '서브메뉴 진입'],
    sections: [
      {
        title: '운영 현황 요약',
        description: '오늘의 호출량, 실패율, 리소스 현황 카드가 들어올 자리입니다.',
      },
      {
        title: '모니터링 바로가기',
        description: 'Chat History, System 사용량으로 이동하는 링크 영역입니다.',
      },
    ],
  },
  'monitoring-chat-history': {
    badge: 'Admin',
    title: 'Monitoring > Chat History',
    description: '대화 이력 조회와 검색을 위한 기본 화면입니다.',
    icon: IconHistory,
    highlights: ['대화 목록', '필터 검색', '상세 조회'],
    sections: [
      {
        title: '이력 테이블',
        description: '사용자, 요청 시간, 세션 ID 등을 조회하는 표가 들어올 자리입니다.',
      },
      {
        title: '상세 패널',
        description: '선택한 대화 상세와 메시지 타임라인이 표시될 수 있습니다.',
      },
    ],
  },
  'monitoring-profiler': {
    badge: 'Common',
    title: 'Monitoring > Profiler',
    description: '프로파일링 산출물 기반 성능, 병목, 최적화 힌트를 보여줄 기본 화면입니다.',
    icon: IconActivityHeartbeat,
    highlights: ['KPI 카드', '병목 요약', '프로파일링 아티팩트'],
    sections: [
      {
        title: 'Profiler Summary',
        description: '최근 profiler output dir의 KPI와 집계 요약이 들어올 자리입니다.',
      },
      {
        title: 'Optimization Insights',
        description: 'bottleneck, concurrency spike, caching hint 같은 최적화 정보가 들어올 자리입니다.',
      },
    ],
  },
  'monitoring-execution-trace': {
    badge: 'Common',
    title: 'Monitoring > Execution Trace',
    description: '요청별 실행 흐름, tool call, 단계별 결과를 확인하는 기본 화면입니다.',
    icon: IconActivityHeartbeat,
    highlights: ['Trace 목록', '실행 단계', '오류 및 지연 분석'],
    sections: [
      {
        title: '실행 Trace 목록',
        description: 'run_id, trace_id, 요청자, 상태, 시작 시각을 조회하는 표가 들어올 자리입니다.',
      },
      {
        title: 'Trace 상세',
        description: '선택한 실행의 step, tool call, retry, 최종 응답 타임라인을 보여주는 영역입니다.',
      },
    ],
  },
  'monitoring-system-usage': {
    badge: 'Admin',
    title: 'Monitoring > System 사용량',
    description: 'CPU, 메모리, 처리량 같은 시스템 리소스를 보는 기본 화면입니다.',
    icon: IconAdjustmentsAlt,
    highlights: ['리소스 현황', '처리량', '알림 기준'],
    sections: [
      {
        title: '리소스 상태',
        description: 'CPU, 메모리, GPU, 네트워크 현황 카드가 들어올 자리입니다.',
      },
      {
        title: '알림 관리',
        description: '임계치 기반 경고나 상태 변화 로그를 연결할 수 있습니다.',
      },
    ],
  },
};

export function AppSectionPage({
  menuKey,
  onEnterChat,
}: {
  menuKey: MenuKey;
  role: SimpleUserRole;
  userId: string;
  onEnterChat?: () => void;
}) {
  const page = pageDefinitions[menuKey];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#111215] text-white">
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-8 md:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
          <section className="overflow-hidden rounded-[28px] border border-white/10 bg-[#18191d] shadow-[0_20px_60px_rgba(0,0,0,0.28)]">
            <div className="bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_35%),linear-gradient(135deg,_rgba(255,255,255,0.03),_transparent_55%)] p-6">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-200">
                      {page.badge}
                    </span>
                    <span className="text-xs uppercase tracking-[0.22em] text-zinc-500">
                      App Section
                    </span>
                  </div>
                  <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
                    {page.title}
                  </h1>
                  <p className="mt-3 max-w-3xl text-sm leading-7 text-zinc-300">
                    {page.description}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3 lg:max-w-[420px] lg:flex-1">
                  {page.highlights.map((item) => (
                    <div
                      key={item}
                      className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3"
                    >
                      <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                        Highlight
                      </p>
                      <p className="mt-2 text-sm font-medium text-white">{item}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {menuKey === 'monitoring-chat-history' ? (
            <MonitoringChatHistoryPanel onEnterChat={onEnterChat} />
          ) : menuKey === 'monitoring-profiler' ? (
            <MonitoringProfilerPanel />
          ) : menuKey === 'monitoring-execution-trace' ? (
            <MonitoringExecutionTracePanel onEnterChat={onEnterChat} />
          ) : menuKey === 'agent-management' ? (
            <AgentManagementPanel focus="agent" />
          ) : menuKey === 'agent-management-mcp' ? (
            <AgentManagementPanel focus="mcp" />
          ) : menuKey === 'llm-management' ? (
            <LlmManagementPanel />
          ) : (
            <>
              <section className="grid gap-4 md:grid-cols-3">
                {page.highlights.map((item) => (
                  <div
                    key={item}
                    className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300"
                  >
                    <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                      Placeholder
                    </p>
                    <p className="mt-3 text-lg font-semibold text-white">{item}</p>
                    <p className="mt-2 leading-6 text-zinc-400">
                      이 위치에 실제 {item} 컴포넌트를 연결할 수 있습니다.
                    </p>
                  </div>
                ))}
              </section>

              <section className="grid gap-4 lg:grid-cols-2">
                {page.sections.map((section) => (
                  <div
                    key={section.title}
                    className="rounded-3xl border border-dashed border-white/10 bg-black/20 p-6"
                  >
                    <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                      Section
                    </p>
                    <h2 className="mt-3 text-xl font-semibold text-white">
                      {section.title}
                    </h2>
                    <p className="mt-3 text-sm leading-7 text-zinc-300">
                      {section.description}
                    </p>
                  </div>
                ))}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
