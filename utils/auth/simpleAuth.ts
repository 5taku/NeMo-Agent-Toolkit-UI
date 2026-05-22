import {
  USER_ID_COOKIE_NAME,
  USER_ROLE_COOKIE_NAME,
} from '@/constants'

export type SimpleUserRole = 'user' | 'admin'

export interface SimpleAuthSession {
  userId: string
  role: SimpleUserRole
}

const SIMPLE_AUTH_STORAGE_KEY = 'nemo-simple-auth-session'
const SIMPLE_AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30
const SIMPLE_USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,8}$/

function normalizeUserId(rawUserId: string) {
  return rawUserId.trim()
}

export function resolveSimpleAuthSession(rawUserId: string): SimpleAuthSession | null {
  const userId = normalizeUserId(rawUserId)

  if (!userId) {
    return null
  }

  if (userId.toLowerCase() === 'admin') {
    return {
      userId: 'admin',
      role: 'admin',
    }
  }

  if (SIMPLE_USER_ID_PATTERN.test(userId)) {
    return {
      userId,
      role: 'user',
    }
  }

  return null
}

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${SIMPLE_AUTH_COOKIE_MAX_AGE}; samesite=lax`
}

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax`
}

export function persistSimpleAuthSession(session: SimpleAuthSession) {
  localStorage.setItem(SIMPLE_AUTH_STORAGE_KEY, JSON.stringify(session))
  setCookie(USER_ID_COOKIE_NAME, session.userId)
  setCookie(USER_ROLE_COOKIE_NAME, session.role)
}

export function clearSimpleAuthSession() {
  localStorage.removeItem(SIMPLE_AUTH_STORAGE_KEY)
  clearCookie(USER_ID_COOKIE_NAME)
  clearCookie(USER_ROLE_COOKIE_NAME)
}

export function getStoredSimpleAuthSession(): SimpleAuthSession | null {
  if (typeof window === 'undefined') {
    return null
  }

  const rawSession = localStorage.getItem(SIMPLE_AUTH_STORAGE_KEY)
  if (!rawSession) {
    return null
  }

  try {
    const parsed = JSON.parse(rawSession) as Partial<SimpleAuthSession>
    if (
      typeof parsed.userId === 'string' &&
      (parsed.role === 'user' || parsed.role === 'admin')
    ) {
      return {
        userId: parsed.userId,
        role: parsed.role,
      }
    }
  } catch {
    return null
  }

  return null
}
