import { completeCallback } from '../AccountAuth/AccountAuth.ts'
import { getSafeReturnUrl } from '../GetSafeReturnUrl/GetSafeReturnUrl.ts'
import { clearPendingOidcAuthState, loadPendingOidcAuthState } from '../OidcAuthState/OidcAuthState.ts'

export interface AuthCallbackOptions {
  readonly backendUrl?: string
  readonly href: string
}

interface AuthCallbackRedirect {
  readonly type: 'redirect'
  readonly url: string
}

interface AuthCallbackError {
  readonly message: string
  readonly returnUrl: string
  readonly type: 'error'
}

export type AuthCallbackResult = AuthCallbackError | AuthCallbackRedirect

const genericErrorMessage = 'Sign in could not be completed. Please try again.'

const hasCallbackParams = (href: string): boolean => {
  const { searchParams } = new URL(href)
  return searchParams.has('code') || searchParams.has('error')
}

export const handleAuthCallback = async (options: AuthCallbackOptions): Promise<AuthCallbackResult> => {
  const { href } = options
  // Completing the login clears the pending state, which includes the return url.
  const pendingAuthState = await loadPendingOidcAuthState()
  const returnUrl = getSafeReturnUrl(pendingAuthState?.returnUrl || '', href)
  if (!hasCallbackParams(href)) {
    return { type: 'redirect', url: returnUrl }
  }
  try {
    const { authErrorMessage, userState } = await completeCallback(options)
    // Without pending state the callback was already handled, for example when the page is reloaded.
    const isAlreadyHandled = !pendingAuthState && userState === 'loggedIn'
    if (authErrorMessage && !isAlreadyHandled) {
      return { message: authErrorMessage, returnUrl, type: 'error' }
    }
    if (userState !== 'loggedIn') {
      return { message: genericErrorMessage, returnUrl, type: 'error' }
    }
    return { type: 'redirect', url: returnUrl }
  } catch {
    // The authorization code can only be used once. The error can contain the backend response, so it is not shown.
    await clearPendingOidcAuthState()
    return { message: genericErrorMessage, returnUrl, type: 'error' }
  }
}
