import { expect, jest, test } from '@jest/globals'
import { completeBrowserOidcLogin } from '../src/parts/CompleteBrowserOidcLogin/CompleteBrowserOidcLogin.ts'
import {
  clearOidcCallbackUrl,
  clearPendingOidcAuthState,
  loadPendingOidcAuthState,
  saveOidcCallbackUrl,
  savePendingOidcAuthState,
} from '../src/parts/OidcAuthState/OidcAuthState.ts'

const getRequestUrl = (input: unknown): string => {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  if (input instanceof Request) {
    return input.url
  }
  return ''
}

test('completeBrowserOidcLogin exchanges the callback code from stored callback url and returns the logged in state', async () => {
  await savePendingOidcAuthState({
    clientId: 'lvce-editor-web',
    codeVerifier: 'verifier-1',
    redirectUri: 'https://client.test/auth/callback',
    returnUrl: 'https://client.test/lvce-editor/settings?tab=accounts#current',
    state: 'state-1',
  })
  await expect(loadPendingOidcAuthState()).resolves.toMatchObject({
    returnUrl: 'https://client.test/lvce-editor/settings?tab=accounts#current',
  })
  await saveOidcCallbackUrl('https://client.test/auth/callback?code=code-1&state=state-1')

  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (...args: readonly unknown[]): Promise<Response> => {
    const url = getRequestUrl(args[0])
    if (url === 'https://client.test/account/me') {
      return Response.json({ displayName: 'Test User' })
    }
    return Response.json({
      access_token: 'oidc-access-token-1',
      refresh_token: 'oidc-refresh-token-1',
      token_type: 'bearer',
    })
  })

  try {
    const result = await completeBrowserOidcLogin('https://client.test/')

    expect(result).toStrictEqual({
      authAccessToken: 'oidc-access-token-1',
      authClientId: 'lvce-editor-web',
      authErrorMessage: '',
      authRefreshToken: 'oidc-refresh-token-1',
      userName: 'Test User',
      userState: 'loggedIn',
    })
  } finally {
    fetchMock.mockRestore()
    await clearOidcCallbackUrl()
    await clearPendingOidcAuthState()
  }
})
