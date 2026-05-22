'use client';

import {
  IconActivityHeartbeat,
  IconChevronDown,
  IconChevronRight,
  IconDatabase,
  IconSettings,
  IconUserPentagon,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';

import type { MenuKey } from '@/components/AppNavigation/appMenu';
import type { SimpleUserRole } from '@/utils/auth/simpleAuth';

interface MenuItem {
  key: MenuKey;
  label: string;
  description: string;
  icon?: typeof IconSettings;
  children?: MenuItem[];
}

const adminMenuItems: MenuItem[] = [
  {
    key: 'agent-management',
    label: 'Agent 관리',
    description: '에이전트 구성 및 운영 설정',
    icon: IconUserPentagon,
    children: [
      {
        key: 'agent-management-mcp',
        label: 'MCP',
        description: 'MCP 연결 및 관리',
      },
    ],
  },
  {
    key: 'llm-management',
    label: 'LLM 관리',
    description: '모델 연결, 정책, 버전 관리',
    icon: IconSettings,
  },
  {
    key: 'guardrail-management',
    label: '가드레일 관리',
    description: '정책, 차단 규칙, 예외 설정',
    icon: IconSettings,
  },
  {
    key: 'monitoring',
    label: 'Monitoring',
    description: '운영 현황 모니터링',
    icon: IconDatabase,
    children: [
      {
        key: 'monitoring-chat-history',
        label: 'Chat History',
        description: '대화 이력 조회',
      },
      {
        key: 'monitoring-profiler',
        label: 'Profiler',
        description: '프로파일링 결과 요약 조회',
      },
      {
        key: 'monitoring-execution-trace',
        label: 'Execution Trace',
        description: '워크플로우 실행 추적 조회',
      },
      {
        key: 'monitoring-system-usage',
        label: 'System 사용량',
        description: '시스템 리소스 상태 확인',
      },
    ],
  },
];

const userMenuItems: MenuItem[] = [
  {
    key: 'monitoring',
    label: 'Monitoring',
    description: '대화 및 실행 이력 조회',
    icon: IconDatabase,
    children: [
      {
        key: 'monitoring-chat-history',
        label: 'Chat History',
        description: '대화 이력 조회',
      },
      {
        key: 'monitoring-profiler',
        label: 'Profiler',
        description: '프로파일링 결과 요약 조회',
      },
      {
        key: 'monitoring-execution-trace',
        label: 'Execution Trace',
        description: '실행 추적 조회',
      },
    ],
  },
];

function menuButtonClasses(active: boolean) {
  return [
    'flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-[14px] leading-3 transition-colors duration-200',
    active
      ? 'bg-emerald-500/10 text-emerald-100'
      : 'text-white hover:bg-gray-500/10',
  ].join(' ');
}

export function RoleBasedAppMenu({
  role,
  activeMenuKey,
  onMenuSelect,
}: {
  role: SimpleUserRole;
  activeMenuKey: MenuKey | null;
  onMenuSelect?: (_key: MenuKey) => void;
}) {
  const [agentManagementOpen, setAgentManagementOpen] = useState(role === 'admin');
  const [monitoringOpen, setMonitoringOpen] = useState(true);

  const menuItems = role === 'admin' ? adminMenuItems : userMenuItems;

  useEffect(() => {
    setAgentManagementOpen(
      role === 'admin' &&
        (activeMenuKey ? activeMenuKey.startsWith('agent-management') : true),
    );
    setMonitoringOpen(
      activeMenuKey ? activeMenuKey.startsWith('monitoring') : true,
    );
  }, [role, activeMenuKey]);

  return (
    <section className="w-full pt-2">
      <div className="px-3 pb-1">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] uppercase tracking-[0.2em] text-zinc-500">
            Service Menu
          </p>
          <span
            className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${
              role === 'admin'
                ? 'bg-amber-300/20 text-amber-100'
                : 'bg-emerald-400/20 text-emerald-100'
            }`}
          >
            {role}
          </span>
        </div>
      </div>

      <div className="space-y-1">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isExpandable =
            item.key === 'agent-management' || item.key === 'monitoring';
          const isActive = activeMenuKey === item.key;

          if (isExpandable) {
            const isOpen =
              item.key === 'agent-management' ? agentManagementOpen : monitoringOpen;

            const isChildActive =
              item.key === 'agent-management'
                ? activeMenuKey === 'agent-management-mcp'
                : activeMenuKey === 'monitoring-chat-history' ||
                  activeMenuKey === 'monitoring-profiler' ||
                  activeMenuKey === 'monitoring-execution-trace' ||
                  activeMenuKey === 'monitoring-system-usage';

            return (
              <div key={item.key} className="w-full">
                <button
                  className={menuButtonClasses(
                    isActive || isChildActive,
                  )}
                  onClick={() => {
                    if (item.key === 'agent-management') {
                      setAgentManagementOpen((current) => !current);
                    } else {
                      setMonitoringOpen((current) => !current);
                    }
                    onMenuSelect?.(item.key);
                  }}
                  type="button"
                >
                  <div>{Icon ? <Icon size={18} /> : <IconActivityHeartbeat size={18} />}</div>
                  <div className="flex flex-1 items-center justify-between gap-3">
                    <span>{item.label}</span>
                    {isOpen ? (
                      <IconChevronDown size={16} className="text-zinc-400" />
                    ) : (
                      <IconChevronRight size={16} className="text-zinc-400" />
                    )}
                  </div>
                </button>

                {isOpen && item.children && (
                  <div className="space-y-1 pl-6">
                    {item.children.map((child) => {
                      const childActive = activeMenuKey === child.key;

                      return (
                        <button
                          key={child.key}
                          className={[
                            'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[13px] transition-colors duration-200',
                            childActive
                              ? 'bg-emerald-500/10 text-emerald-100'
                              : 'text-zinc-300 hover:bg-gray-500/10 hover:text-white',
                          ].join(' ')}
                          onClick={() => {
                            onMenuSelect?.(child.key);
                          }}
                          type="button"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                          <span>{child.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={item.key}
              className={menuButtonClasses(isActive)}
              onClick={() => {
                onMenuSelect?.(item.key);
              }}
              type="button"
            >
              <div>{Icon ? <Icon size={18} /> : <IconSettings size={18} />}</div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
