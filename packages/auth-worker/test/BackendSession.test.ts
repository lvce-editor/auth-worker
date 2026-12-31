import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import { PlatformType } from '@lvce-editor/constants'
import { RendererWorker } from '@lvce-editor/rpc-registry'
import * as AccountAuth from '../src/parts/AccountAuth/AccountAuth.ts'
import { setAuthPlatform, setUseNativeAuth } from '../src/parts/AuthPlatform/AuthPlatform.ts'
import { clearPersistentAuthValue, getPersistentAuthValue, setPersistentAuthValue } from '../src/parts/PersistentAuthValue/PersistentAuthValue.ts'

const backendUrl = 'https://backend.test'
const hour = 3_600_000
const RE_TOKEN_B = /^token-B-/
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')

// The login cookie is only visible to the backend, so the fake backend owns it.
const backend = {
  accessTokenLifetime: hour,
  calls: [] as string[],
  cookieUser: '',
  status: 200,
  tokenCount: 0,
}

const handleRequest = async (...args: readonly unknown[]): Promise<Response> => {
  const url = new URL(String(args[0]))
  const options = (args[1] || {}) as { readonly credentials?: string; readonly headers?: HeadersInit; readonly method?: string }
  backend.calls.push(`${options.method || 'GET'} ${url.pathname}`)
  if (url.pathname === '/account/me') {
    const token = new Headers(options.headers).get('Authorization') || ''
    const id = token.split('-', 2)[1]
    return Response.json({ displayName: `User ${id}`, id })
  }
  expect(options.credentials).toBe('include')
  if (backend.status !== 200) {
    return Response.json({ error: 'Backend unavailable.' }, { status: backend.status })
  }
  if (url.pathname === '/auth/logout') {
    backend.cookieUser = ''
    return new Response(null, { status: 204 })
  }
  expect(url.pathname).toBe('/auth/refresh')
  if (!backend.cookieUser) {
    return Response.json({ error: 'LVCE refresh token required.' }, { status: 401 })
  }
  backend.tokenCount++
  return Response.json({
    accessToken: `token-${backend.cookieUser}-${backend.tokenCount}`,
    accessTokenExpiresAt: Date.now() + backend.accessTokenLifetime,
    userName: `User ${backend.cookieUser}`,
  })
}

const setLocation = (href: string): void => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL(href) })
}

const storeOidcAccount = async (): Promise<void> => {
  const id = 'A'
  const account = {
    backendUrl,
    id: `${backendUrl}/${id}`,
    profile: { displayName: `User ${id}`, email: '', id, provider: 'LVCE Editor' },
    session: {
      authAccessToken: `oidc-${id}`,
      authAccessTokenExpiresAt: Date.now() + hour,
      authClientId: 'client',
      authErrorMessage: '',
      authRefreshToken: `refresh-${id}`,
      userState: 'loggedIn',
    },
  }
  await setPersistentAuthValue('accountSessions', JSON.stringify({ accounts: [account], activeId: account.id, revision: 0 }))
}

beforeEach(() => {
  Object.assign(backend, { accessTokenLifetime: hour, calls: [], cookieUser: '', status: 200, tokenCount: 0 })
  setAuthPlatform(PlatformType.Web)
  setLocation(`${backendUrl}/chat-editor/authWorkerMain.js`)
  jest.spyOn(globalThis, 'fetch').mockImplementation(handleRequest)
  RendererWorker.registerMockRpc({
    'Layout.getBackendUrl'(): string {
      return backendUrl
    },
    'Layout.getHref'(): string {
      return `${backendUrl}/chat`
    },
  })
})

afterEach(async () => {
  jest.restoreAllMocks()
  setUseNativeAuth(false)
  Object.defineProperty(globalThis, 'location', originalLocation || { configurable: true, value: undefined })
  await clearPersistentAuthValue('accountSessions')
})

test('uses the backend login without a second login', async () => {
  backend.cookieUser = 'A'
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({
    authAccessToken: 'token-A-1',
    authErrorMessage: '',
    userName: 'User A',
    userState: 'loggedIn',
  })
  expect(await AccountAuth.getAccessToken({ refresh: 'if-needed' })).toBe('token-A-1')
  expect(await AccountAuth.getAccounts()).toMatchObject([{ active: true, id: `${backendUrl}/A`, signedIn: true }])
  expect(backend.calls).toStrictEqual(['POST /auth/refresh', 'GET /account/me'])
})

test('stays logged out without a backend login', async () => {
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({ authErrorMessage: '', userState: 'loggedOut' })
  expect(await AccountAuth.getAccessToken({ refresh: 'if-needed' })).toBe('')
})

test('renews an expired access token once for concurrent requests', async () => {
  backend.cookieUser = 'A'
  backend.accessTokenLifetime = -1
  await AccountAuth.initialize({ backendUrl })
  backend.accessTokenLifetime = hour
  const locks = { tail: Promise.resolve() }
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
  const request = async (_name: string, callback: () => Promise<void>): Promise<void> => {
    const previous = locks.tail
    const current = (async (): Promise<void> => {
      await previous
      await callback()
    })()
    locks.tail = current
    return current
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request } } })
  try {
    const refresh = { refresh: 'if-needed' } as const
    expect(await Promise.all([AccountAuth.getAccessToken(refresh), AccountAuth.getAccessToken(refresh)])).toStrictEqual(['token-A-2', 'token-A-2'])
    expect(backend.tokenCount).toBe(2)
  } finally {
    Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
  }
})

test('replaces the previous user after the backend user changed', async () => {
  await storeOidcAccount()
  backend.cookieUser = 'B'
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({ authAccessToken: 'token-B-1', userName: 'User B' })
  expect(await AccountAuth.getAccounts()).toMatchObject([{ active: true, id: `${backendUrl}/B` }])
  expect(await getPersistentAuthValue('accountSessions')).not.toContain('refresh-A')
})

test('never renews one user with the login of another user', async () => {
  backend.cookieUser = 'A'
  await AccountAuth.initialize({ backendUrl })
  backend.cookieUser = 'B'
  expect(await AccountAuth.getAccessToken({ refresh: 'always' })).toMatch(RE_TOKEN_B)
  expect(await AccountAuth.getAccounts()).toMatchObject([{ active: true, displayName: 'User B', id: `${backendUrl}/B` }])
})

test('ends the chat session after a backend logout', async () => {
  await storeOidcAccount()
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({ userState: 'loggedOut' })
  backend.cookieUser = 'A'
  await AccountAuth.initialize({ backendUrl })
  backend.cookieUser = ''
  expect(await AccountAuth.getAccessToken({ refresh: 'always' })).toBe('')
  expect(await AccountAuth.getAccounts()).toStrictEqual([])
})

test('ends the backend login when logging out of the chat', async () => {
  backend.cookieUser = 'A'
  await AccountAuth.initialize({ backendUrl })
  expect(await AccountAuth.logout()).toMatchObject({ authAccessToken: '', userState: 'loggedOut' })
  expect(backend.cookieUser).toBe('')
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({ userState: 'loggedOut' })
})

test('reports a failed backend logout and keeps the session', async () => {
  backend.cookieUser = 'A'
  await AccountAuth.initialize({ backendUrl })
  backend.status = 503
  await expect(AccountAuth.logout()).rejects.toThrow('Unable to sign out (503).')
  expect(await AccountAuth.getAccessToken()).toBe('token-A-1')
})

test('keeps the stored session when the backend is unavailable', async () => {
  backend.cookieUser = 'A'
  await AccountAuth.initialize({ backendUrl })
  backend.status = 503
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({
    authAccessToken: 'token-A-1',
    authErrorMessage: 'Backend unavailable.',
    userState: 'loggedIn',
  })
})

test.each([
  ['another origin', 'https://lvce-editor.github.io/authWorkerMain.js', false],
  ['a native login', `${backendUrl}/authWorkerMain.js`, true],
])('keeps the stored account and ignores the backend cookie for %s', async (_name, href, useNativeAuth) => {
  setLocation(href)
  setUseNativeAuth(useNativeAuth)
  await storeOidcAccount()
  backend.cookieUser = 'B'
  expect(await AccountAuth.initialize({ backendUrl })).toMatchObject({ authAccessToken: 'oidc-A', userState: 'loggedIn' })
  await AccountAuth.logout()
  expect(backend.calls).toStrictEqual([])
  expect(backend.cookieUser).toBe('B')
})
