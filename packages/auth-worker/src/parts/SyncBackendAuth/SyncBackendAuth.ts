import type { LoginResult } from '../HandleClickLoginTypes/HandleClickLoginTypes.ts'
import { completeBrowserOidcLogin } from '../CompleteBrowserOidcLogin/CompleteBrowserOidcLogin.ts'
import { getLoggedOutBackendAuthState } from '../GetLoggedOutBackendAuthState/GetLoggedOutBackendAuthState.ts'
import * as MockBackendAuth from '../MockBackendAuth/MockBackendAuth.ts'
import { parseBackendAuthResponse } from '../ParseBackendAuthResponse/ParseBackendAuthResponse.ts'
import { persistLoginResult } from '../PersistLoginResult/PersistLoginResult.ts'
import { refreshBackendSession } from '../RefreshBackendSession/RefreshBackendSession.ts'
import { restoreOidcAuth } from '../RestoreOidcAuth/RestoreOidcAuth.ts'

export const syncBackendAuth = async (backendUrl: string): Promise<LoginResult> => {
  if (!backendUrl) {
    return getLoggedOutBackendAuthState('Backend URL is missing.')
  }
  try {
    const completedBrowserLogin = await completeBrowserOidcLogin(backendUrl)
    if (completedBrowserLogin) {
      return await persistLoginResult(completedBrowserLogin)
    }
    const restoredOidcAuth = await restoreOidcAuth(backendUrl)
    if (restoredOidcAuth) {
      return await persistLoginResult(restoredOidcAuth)
    }
    if (MockBackendAuth.hasPendingMockRefreshResponse()) {
      const mockResponse = await MockBackendAuth.consumeNextRefreshResponse()
      return parseBackendAuthResponse(mockResponse)
    }
    const backendSession = await refreshBackendSession(backendUrl)
    return backendSession ? await persistLoginResult(backendSession) : getLoggedOutBackendAuthState()
  } catch (error) {
    const authErrorMessage = error instanceof Error && error.message ? error.message : 'Backend authentication failed.'
    return getLoggedOutBackendAuthState(authErrorMessage)
  }
}
