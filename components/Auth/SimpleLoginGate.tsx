'use client'

import { FormEvent, useState } from 'react'

import { APPLICATION_NAME } from '@/constants'
import {
  resolveSimpleAuthSession,
  type SimpleAuthSession,
} from '@/utils/auth/simpleAuth'

interface SimpleLoginGateProps {
  onLogin: (_session: SimpleAuthSession) => void
}

export function SimpleLoginGate({ onLogin }: SimpleLoginGateProps) {
  const [userId, setUserId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const session = resolveSimpleAuthSession(userId)
    if (!session) {
      setError('Use admin or a user ID up to 8 letters, numbers, "_" or "-".')
      return
    }

    setError('')
    onLogin(session)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-6 py-10 text-zinc-100">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur">
        <div className="mb-8">
          <p className="text-xs uppercase tracking-[0.3em] text-emerald-300/80">
            Simple Access
          </p>
          <h1 className="mt-3 text-3xl font-semibold text-white">
            {APPLICATION_NAME}
          </h1>
          <p className="mt-3 text-sm leading-6 text-zinc-300">
            This POC only separates operator and user sessions. Password is
            present for layout only.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <label className="block">
            <span className="mb-2 block text-sm text-zinc-300">User ID</span>
            <input
              autoComplete="username"
              className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-base text-white outline-none transition focus:border-emerald-400"
              onChange={(event) => setUserId(event.target.value)}
              placeholder='Try "admin" or "user"'
              value={userId}
            />
          </label>

          <label className="block">
            <span className="mb-2 block text-sm text-zinc-300">Password</span>
            <input
              autoComplete="current-password"
              className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-base text-white outline-none transition focus:border-emerald-400"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="No validation in this POC"
              type="password"
              value={password}
            />
          </label>

          {error ? (
            <p className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </p>
          ) : (
            <p className="text-xs leading-5 text-zinc-400">
              `admin` logs in as operator. Any 1 to 8 character ID matching
              letters, numbers, `_`, or `-` logs in as user.
            </p>
          )}

          <button
            className="w-full rounded-2xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300"
            type="submit"
          >
            Login
          </button>
        </form>

        <button
          className="mt-4 text-sm text-zinc-400 transition hover:text-zinc-200"
          type="button"
        >
          Forget password?
        </button>
      </div>
    </div>
  )
}
