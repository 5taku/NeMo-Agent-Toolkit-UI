'use client';

import { useState } from 'react';

interface AdminPocMenuProps {
  userId: string;
}

export function AdminPocMenu({ userId }: AdminPocMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        className="flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-300/15 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-amber-100 transition hover:border-amber-200 hover:bg-amber-300/20"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span className="inline-block h-2 w-2 rounded-full bg-amber-300" />
        Admin View
      </button>

      {open && (
        <div className="absolute right-0 top-12 w-72 rounded-3xl border border-amber-200/20 bg-zinc-950/95 p-4 text-left text-sm text-zinc-100 shadow-2xl backdrop-blur">
          <div className="mb-3">
            <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300">
              Operator Menu
            </p>
            <p className="mt-2 text-sm text-zinc-300">
              Logged in as <span className="font-semibold text-white">{userId}</span>
            </p>
          </div>

          <div className="space-y-2">
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
                Mode
              </p>
              <p className="mt-1 text-sm text-white">Operator controls enabled</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
                Transcript
              </p>
              <p className="mt-1 text-sm text-white">
                Requests include admin identity headers
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
                POC
              </p>
              <p className="mt-1 text-sm text-white">
                This menu is display-only and does not gate backend permissions.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
