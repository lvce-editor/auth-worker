import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import { PlatformType } from '@lvce-editor/constants'
import * as AccountAuth from '../src/parts/AccountAuth/AccountAuth.ts'
import { setAuthPlatform } from '../src/parts/AuthPlatform/AuthPlatform.ts'
import { commandMap } from '../src/parts/CommandMap/CommandMap.ts'
import { handleAuthCallback } from '../src/parts/HandleAuthCallback/HandleAuthCallback.ts'
import { clearPendingOidcAuthState, loadPendingOidcAuthState, savePendingOidcAuthState } from '../src/parts/OidcAuthState/OidcAuthState.ts'
import { clearPersistentAuthValue } from '../src/parts/PersistentAuthValue/PersistentAuthValue.ts'

const backendUrl = 'https://backend.test'
const redirectUri = 'https://client.test/app/auth/callback'
const returnUrl = 'https://client.test/app/settings?tab=accounts#current'
const href = `${redirectUri}?code=code-1&state=state-1`
const genericErrorMessage = 'Sign in could not be completed. Please try again.'

const savePending = async (): Promise<void> => {
  await savePendingOidcAuthState({ clientId: 'lvce-editor-web', codeVerifier: 'verifier-1', redirectUri, returnUrl, state: 'state-1' })
}

const mockBackend = (getTokenResponse: () => Response): string[] => {
  const calls: string[] = []
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (...args: readonly unknown[]): Promise<Response> => {
    const url = args[0] instanceof Request ? args[0].url : String(args[0])
    calls.push(url)
    return url.endsWith('/account/me') ? Response.json({ displayName: 'Test User', id: 'user-1' }) : getTokenResponse()
  })
  return calls
}

const getTokens = (): Response => {
  return Response.json({ access_token: 'access-1', expires_in: 3600, refresh_token: 'refresh-1', token_type: 'bearer' })
}

const clearState = async (): Promise<void> => {
  await clearPendingOidcAuthState()
  await clearPersistentAuthValue('accountSessions')
}

beforeEach(async () => {
  setAuthPlatform(PlatformType.Web)
  await clearState()
})

afterEach(async () => {
  jest.restoreAllMocks()
  await clearState()
})

test('is registered as a command', () => {
  expect(commandMap['Auth.handleCallback']).toBe(handleAuthCallback)
})

test('persists the session and redirects to the page that started the login', async () => {
  mockBackend(getTokens)
  await savePending()

  expect(await handleAuthCallback({ backendUrl, href })).toStrictEqual({ type: 'redirect', url: returnUrl })
  expect(await loadPendingOidcAuthState()).toBeUndefined()
  expect(await AccountAuth.getAccessToken({ backendUrl })).toBe('access-1')
})

test('does not exchange the code again when the callback page is reloaded', async () => {
  const calls = mockBackend(getTokens)
  await savePending()
  await handleAuthCallback({ backendUrl, href })
  const callCount = calls.length

  expect(await handleAuthCallback({ backendUrl, href })).toStrictEqual({ type: 'redirect', url: 'https://client.test/app/' })
  expect(calls).toHaveLength(callCount)
})

test('redirects when the callback page is opened without a response', async () => {
  const calls = mockBackend(getTokens)

  expect(await handleAuthCallback({ backendUrl, href: redirectUri })).toStrictEqual({ type: 'redirect', url: 'https://client.test/app/' })
  expect(calls).toStrictEqual([])
})

test('returns an error when the pending state is missing', async () => {
  const calls = mockBackend(getTokens)

  expect(await handleAuthCallback({ backendUrl, href })).toStrictEqual({
    message: 'Authentication state is missing.',
    returnUrl: 'https://client.test/app/',
    type: 'error',
  })
  expect(calls).toStrictEqual([])
})

test.each([
  ['provider error', `${redirectUri}?error=access_denied&state=state-1`, 'access_denied'],
  ['provider error description', `${redirectUri}?error=access_denied&error_description=Login%20denied.&state=state-1`, 'Login denied.'],
  ['state mismatch', `${redirectUri}?code=code-1&state=other`, 'Authentication state mismatch.'],
  [
    'redirect uri mismatch',
    'https://client.test/other/auth/callback?code=code-1&state=state-1',
    'Authentication returned to an unexpected redirect URI.',
  ],
])('returns an error for %s without exchanging the code', async (_name, callbackHref, message) => {
  const calls = mockBackend(getTokens)
  await savePending()

  expect(await handleAuthCallback({ backendUrl, href: callbackHref })).toStrictEqual({ message, returnUrl, type: 'error' })
  expect(calls).toStrictEqual([])
  expect(await loadPendingOidcAuthState()).toBeUndefined()
})

test('shows a new login error even when another account is signed in', async () => {
  mockBackend(getTokens)
  await savePending()
  await handleAuthCallback({ backendUrl, href })
  await savePending()

  expect(await handleAuthCallback({ backendUrl, href: `${redirectUri}?error=access_denied` })).toStrictEqual({
    message: 'access_denied',
    returnUrl,
    type: 'error',
  })
  expect(await AccountAuth.getAccessToken({ backendUrl })).toBe('access-1')
})

test('hides the backend response and clears the pending state when the token exchange fails', async () => {
  mockBackend(() => Response.json({ error: 'invalid_grant', error_description: 'sensitive' }, { status: 400 }))
  await savePending()

  expect(await handleAuthCallback({ backendUrl, href })).toStrictEqual({ message: genericErrorMessage, returnUrl, type: 'error' })
  expect(await loadPendingOidcAuthState()).toBeUndefined()
})

test('returns an error when no access token was issued', async () => {
  mockBackend(() => Response.json({ access_token: '', token_type: 'bearer' }))
  await savePending()

  expect(await handleAuthCallback({ backendUrl, href })).toStrictEqual({ message: genericErrorMessage, returnUrl, type: 'error' })
})
