import { afterEach, expect, test } from '@jest/globals'
import { PlatformType } from '@lvce-editor/constants'
import { MainProcess, RendererWorker } from '@lvce-editor/rpc-registry'
import type { RefreshOidcTokensResult } from '../src/parts/RefreshOidcTokens/RefreshOidcTokens.ts'
import { configure } from '../src/parts/Configure/Configure.ts'
import { getAccessToken } from '../src/parts/GetAccessToken/GetAccessToken.ts'
import { clearStoredOidcClientId, saveOidcClientId } from '../src/parts/OidcAuthState/OidcAuthState.ts'
import { clearPersistentAuthValue, getPersistentAuthValue, setPersistentAuthValue } from '../src/parts/PersistentAuthValue/PersistentAuthValue.ts'

afterEach(async () => {
  await configure({ platform: PlatformType.Web })
  await clearStoredOidcClientId()
  await clearPersistentAuthValue('accessTokenExpiresAt')
})

test('configures lazy token access to refresh an Electron secret without restoring a session', async () => {
  await configure({ platform: PlatformType.Electron })
  using mockRendererWorkerRpc = RendererWorker.registerMockRpc({
    'Layout.getBackendUrl'(): string {
      return 'https://api.example.com'
    },
  })
  expect(mockRendererWorkerRpc).toBeDefined()
  using mockMainProcessRpc = MainProcess.registerMockRpc({
    'SecretStorage.get'(_storageId: string, key: string): string {
      return key === 'accessToken' ? 'expired-secret' : 'refresh-secret'
    },
    'SecretStorage.store'() {},
  })
  expect(mockMainProcessRpc.invocations).toStrictEqual([])
  await Promise.all([saveOidcClientId('client'), setPersistentAuthValue('accessTokenExpiresAt', '1000')])
  const refreshCalls: Array<readonly [string, string, string]> = []
  const refreshTokens = async (backendUrl: string, clientId: string, refreshToken: string): Promise<RefreshOidcTokensResult> => {
    refreshCalls.push([backendUrl, clientId, refreshToken])
    return { accessToken: 'fresh-secret', expiresIn: 3600, refreshToken: 'rotated-secret' }
  }

  await expect(getAccessToken({ refresh: 'if-needed' }, refreshTokens, 2000)).resolves.toBe('fresh-secret')
  expect(refreshCalls).toStrictEqual([['https://api.example.com', 'client', 'refresh-secret']])
  expect(mockMainProcessRpc.invocations).toStrictEqual([
    ['SecretStorage.get', 'lvce-editor.auth', 'accessToken'],
    ['SecretStorage.get', 'lvce-editor.auth', 'refreshToken'],
    ['SecretStorage.store', 'lvce-editor.auth', 'accessToken', 'fresh-secret'],
    ['SecretStorage.store', 'lvce-editor.auth', 'refreshToken', 'rotated-secret'],
  ])
})

test('uses browser storage without accessing Electron secret storage on web', async () => {
  using mockMainProcessRpc = MainProcess.registerMockRpc({
    'SecretStorage.get'(): string {
      throw new Error('Electron secret storage should not be accessed on web.')
    },
    'SecretStorage.store'() {
      throw new Error('Electron secret storage should not be accessed on web.')
    },
  })
  await configure({ platform: PlatformType.Web })

  await setPersistentAuthValue('accessToken', 'browser-token')
  await expect(getPersistentAuthValue('accessToken')).resolves.toBe('browser-token')
  expect(mockMainProcessRpc.invocations).toStrictEqual([])
})
