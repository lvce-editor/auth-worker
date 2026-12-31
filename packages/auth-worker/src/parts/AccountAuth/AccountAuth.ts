import type { AccountProfile, AccountSession } from '../AccountSessions/AccountSessions.ts'
import type { LoginOptions, LoginResult } from '../HandleClickLoginTypes/HandleClickLoginTypes.ts'
import { getAccessTokenExpiresAt, isAccessTokenValid } from '../AccessTokenExpiration/AccessTokenExpiration.ts'
import { createAccountSessions } from '../AccountSessions/AccountSessions.ts'
import { getAuthBackendUrl } from '../AuthBackendUrl/AuthBackendUrl.ts'
import { setAuthPlatform } from '../AuthPlatform/AuthPlatform.ts'
import { completeBrowserOidcLogin, completeOidcLogin } from '../CompleteBrowserOidcLogin/CompleteBrowserOidcLogin.ts'
import { endBackendSession } from '../EndBackendSession/EndBackendSession.ts'
import { getAccountProfile } from '../GetAccountProfile/GetAccountProfile.ts'
import { getLoggedOutBackendAuthState } from '../GetLoggedOutBackendAuthState/GetLoggedOutBackendAuthState.ts'
import { handleClickLogin } from '../HandleClickLogin/HandleClickLogin.ts'
import { getPersistentAuthValue, setPersistentAuthValue } from '../PersistentAuthValue/PersistentAuthValue.ts'
import { refreshBackendSession } from '../RefreshBackendSession/RefreshBackendSession.ts'
import { refreshOidcTokens } from '../RefreshOidcTokens/RefreshOidcTokens.ts'
import { usesBackendSession } from '../UsesBackendSession/UsesBackendSession.ts'

const storageKey = 'accountSessions'
const accounts = createAccountSessions({
  read: () => getPersistentAuthValue(storageKey),
  write: (value) => setPersistentAuthValue(storageKey, value),
})
const refreshes = new Map<string, Promise<void>>()
const state = { login: undefined as Promise<LoginResult> | undefined }

const normalizeBackendUrl = (backendUrl: string): string => new URL(backendUrl).origin

const getNormalizedBackendUrl = async (backendUrl?: string): Promise<string> => {
  const url = await getAuthBackendUrl(backendUrl)
  return url ? normalizeBackendUrl(url) : ''
}

const toAccount = async (backendUrl: string, session: LoginResult): Promise<AccountSession> => {
  const profile = await getAccountProfile(backendUrl, session.authAccessToken || '')
  return { backendUrl, id: `${backendUrl}/${profile.id}`, profile, session: { ...session, userName: profile.displayName } }
}

const addSession = async (backendUrl: string, session: LoginResult, revision: number): Promise<void> => {
  if (session.userState !== 'loggedIn' || !session.authAccessToken) {
    return
  }
  await accounts.add(await toAccount(backendUrl, session), revision)
}

const getActive = async (backendUrl: string): Promise<AccountSession | undefined> => {
  const registry = await accounts.read()
  return registry.accounts.find((account) => account.id === registry.activeId && account.backendUrl === backendUrl)
}

const getCurrentState = async (backendUrl: string, authErrorMessage = ''): Promise<LoginResult> => {
  const account = await getActive(backendUrl)
  return account ? { ...account.session, authErrorMessage } : getLoggedOutBackendAuthState(authErrorMessage)
}

// Windows share the stored refresh token but run separate auth workers. The
// backend rotates refresh tokens and revokes the whole login when a rotated one
// is reused, so refreshes must not overlap across windows either.
const withRefreshLock = async (name: string, operation: () => Promise<void>): Promise<void> => {
  const locks = (globalThis as { readonly navigator?: { readonly locks?: LockManager } }).navigator?.locks
  if (!locks) {
    await operation()
    return
  }
  await locks.request(name, operation)
}

const getBackendSessionLockName = (backendUrl: string): string => `lvce-auth-backend-session:${backendUrl}`

// On the backend origin the login cookie is the only session, so the editor and
// the backend pages always share one user. The lock keeps an older response from
// restoring a session that another window has already ended or switched.
const syncBackendSession = async (backendUrl: string, staleAccessToken?: string): Promise<void> => {
  await withRefreshLock(getBackendSessionLockName(backendUrl), async () => {
    if (staleAccessToken !== undefined) {
      const active = await getActive(backendUrl)
      if (active?.session.authAccessToken !== staleAccessToken) {
        // Another request already renewed or ended this session.
        return
      }
    }
    const session = await refreshBackendSession(backendUrl)
    await accounts.replace(backendUrl, session && (await toAccount(backendUrl, session)))
  })
}

const refresh = async (account: AccountSession): Promise<void> => {
  const { backendUrl, session } = account
  if (usesBackendSession(backendUrl)) {
    await syncBackendSession(backendUrl, session.authAccessToken || '')
    return
  }
  if (!session.authClientId || !session.authRefreshToken) {
    if (session.authAccessTokenExpiresAt && session.authAccessTokenExpiresAt <= Date.now()) {
      await accounts.update(account, getLoggedOutBackendAuthState('Please sign in to this account again.'))
    }
    return
  }
  const key = `${account.id}/${session.authRefreshToken}`
  const pending = refreshes.get(key)
  if (pending) {
    return pending
  }
  const operation = withRefreshLock(`lvce-auth-refresh:${account.id}`, async (): Promise<void> => {
    const registry = await accounts.read()
    const latest = registry.accounts.find((item) => item.id === account.id)
    if (latest?.session.authRefreshToken !== session.authRefreshToken) {
      // Another window already rotated (or removed) this refresh token.
      return
    }
    const tokens = await refreshOidcTokens(backendUrl, session.authClientId!, session.authRefreshToken!)
    const authAccessTokenExpiresAt = getAccessTokenExpiresAt(tokens.expiresIn)
    const { authAccessTokenExpiresAt: _previousExpiry, ...previousSession } = session
    await accounts.update(account, {
      ...previousSession,
      authAccessToken: tokens.accessToken,
      ...(authAccessTokenExpiresAt && { authAccessTokenExpiresAt }),
      authRefreshToken: tokens.refreshToken,
    })
  })
  refreshes.set(key, operation)
  try {
    await operation
  } catch (error) {
    // Network errors must not destroy a retained session. A rejected grant needs another login.
    if (error && typeof error === 'object' && 'error' in error && error.error === 'invalid_grant') {
      await accounts.update(account, getLoggedOutBackendAuthState('Please sign in to this account again.'))
    }
    throw error
  } finally {
    refreshes.delete(key)
  }
}

export interface AccountSummary extends AccountProfile {
  readonly active: boolean
  readonly color: string
  readonly signedIn: boolean
}

export interface ConnectedAccount {
  readonly id: string
  readonly name: string
  readonly provider: string
}

const getConnectedAccountsUrl = (backendUrl: string): URL => new URL('/account/connections', backendUrl)

const getConnectedAccountDisconnectUrl = (backendUrl: string, provider: string): URL =>
  new URL(`/account/connections/${encodeURIComponent(provider)}/disconnect`, backendUrl)

const getConnectionRequestHeaders = (accessToken: string): HeadersInit => {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
  }
}

export const getConnectedAccounts = async (): Promise<readonly ConnectedAccount[]> => {
  const backendUrl = await getNormalizedBackendUrl()
  const accessToken = await getAccessToken({ backendUrl, refresh: 'if-needed' })
  if (!accessToken) {
    return []
  }
  if (backendUrl !== (await getNormalizedBackendUrl())) {
    throw new Error('Account backend changed. Retry connected accounts.')
  }
  const response = await fetch(getConnectedAccountsUrl(backendUrl), {
    headers: getConnectionRequestHeaders(accessToken),
  })
  if (!response.ok) {
    throw new Error(`Unable to load connected accounts (${response.status}).`)
  }
  const payload: unknown = await response.json()
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { connections?: unknown }).connections)) {
    throw new Error('Backend returned invalid connected accounts.')
  }
  return (payload as { connections: ConnectedAccount[] }).connections
}

export const disconnectConnectedAccount = async (provider: string): Promise<void> => {
  const backendUrl = await getNormalizedBackendUrl()
  const accessToken = await getAccessToken({ backendUrl, refresh: 'if-needed' })
  if (!accessToken) {
    throw new Error('Sign in to disconnect connected accounts.')
  }
  if (backendUrl !== (await getNormalizedBackendUrl())) {
    throw new Error('Account backend changed. Retry connected accounts.')
  }
  const response = await fetch(getConnectedAccountDisconnectUrl(backendUrl, provider), {
    headers: getConnectionRequestHeaders(accessToken),
    method: 'POST',
  })
  if (!response.ok) {
    throw new Error(`Unable to disconnect ${provider} (${response.status}).`)
  }
}

export const getAccounts = async (): Promise<readonly AccountSummary[]> => {
  const backendUrl = await getNormalizedBackendUrl()
  const registry = await accounts.read()
  return registry.accounts
    .filter((account) => account.backendUrl === backendUrl)
    .map((account) => ({
      ...account.profile,
      active: account.id === registry.activeId,
      color: 'blue',
      id: account.id,
      signedIn: account.session.userState === 'loggedIn',
    }))
}

export const getAccessToken = async (options: { readonly refresh?: 'if-needed' | 'always'; readonly backendUrl?: string } = {}): Promise<string> => {
  const backendUrl = await getNormalizedBackendUrl(options.backendUrl)
  if (!backendUrl) {
    return ''
  }
  const account = await getActive(backendUrl)
  if (!account) {
    return ''
  }
  if (
    options.refresh === 'always' ||
    (options.refresh === 'if-needed' &&
      !isAccessTokenValid(account.session.authAccessToken || '', String(account.session.authAccessTokenExpiresAt || '')))
  ) {
    try {
      await refresh(account)
    } catch (error) {
      const selected = await getActive(backendUrl)
      if (selected?.id === account.id) {
        throw error
      }
    }
  }
  // A refresh belongs to the identity it started with; selection can change while it is in flight.
  const current = await getActive(backendUrl)
  if (current?.id !== account.id) {
    return getAccessToken(options)
  }
  return current.session.authAccessToken || ''
}

export const initialize = async (options: { readonly backendUrl?: string; readonly platform?: number } = {}): Promise<LoginResult> => {
  if (typeof options.platform === 'number') {
    setAuthPlatform(options.platform)
  }
  const backendUrl = await getNormalizedBackendUrl(options.backendUrl)
  const registry = await accounts.read()
  const completed = await completeBrowserOidcLogin(backendUrl)
  if (completed) {
    await addSession(backendUrl, completed, registry.revision)
    return getCurrentState(backendUrl, completed.authErrorMessage)
  }
  try {
    await (usesBackendSession(backendUrl) ? syncBackendSession(backendUrl) : getAccessToken({ backendUrl, refresh: 'if-needed' }))
    return await getCurrentState(backendUrl)
  } catch (error) {
    return getCurrentState(backendUrl, error instanceof Error ? error.message : 'Unable to refresh the account.')
  }
}

export const completeCallback = async (options: { readonly backendUrl?: string; readonly href: string }): Promise<LoginResult> => {
  const backendUrl = await getNormalizedBackendUrl(options.backendUrl)
  const registry = await accounts.read()
  const completed = await completeOidcLogin(backendUrl, options.href)
  if (completed) {
    await addSession(backendUrl, completed, registry.revision)
  }
  return getCurrentState(backendUrl, completed?.authErrorMessage)
}

export const login = async (options: LoginOptions): Promise<LoginResult> => {
  if (state.login) {
    return state.login
  }
  const operation = (async (): Promise<LoginResult> => {
    const backendUrl = await getNormalizedBackendUrl(options.backendUrl)
    const registry = await accounts.read()
    const result = await handleClickLogin({ ...options, selectAccount: registry.accounts.length > 0 }, async (value) => value)
    await addSession(backendUrl, result, registry.revision)
    return getCurrentState(backendUrl, result.authErrorMessage)
  })()
  state.login = operation
  try {
    return await operation
  } finally {
    state.login = undefined
  }
}

export const useAccount = async (id: string): Promise<LoginResult> => {
  const backendUrl = await getNormalizedBackendUrl()
  const registry = await accounts.read()
  if (registry.accounts.every((account) => !(account.id === id && account.backendUrl === backendUrl))) {
    throw new Error('Account is no longer available.')
  }
  await accounts.select(id)
  return getCurrentState(backendUrl)
}

const endSharedSession = async (backendUrl: string): Promise<void> => {
  await withRefreshLock(getBackendSessionLockName(backendUrl), async () => {
    await endBackendSession(backendUrl)
    await accounts.replace(backendUrl, undefined)
  })
}

export const removeAccount = async (id: string): Promise<LoginResult> => {
  const backendUrl = await getNormalizedBackendUrl()
  const registry = await accounts.read()
  if (registry.accounts.some((account) => account.id === id && account.backendUrl === backendUrl)) {
    await (usesBackendSession(backendUrl) ? endSharedSession(backendUrl) : accounts.remove(id))
  }
  return getCurrentState(backendUrl)
}

export const logout = async (): Promise<LoginResult> => {
  const backendUrl = await getNormalizedBackendUrl()
  const account = await getActive(backendUrl)
  return account ? removeAccount(account.id) : getLoggedOutBackendAuthState()
}

export const syncBackendAuth = async (backendUrl: string): Promise<LoginResult> => initialize({ backendUrl })
