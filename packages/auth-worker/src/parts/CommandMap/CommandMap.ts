import { RpcId } from '@lvce-editor/constants'
import {
  disconnectConnectedAccount,
  getAccessToken,
  getAccounts,
  getConnectedAccounts,
  initialize,
  login,
  logout,
  removeAccount,
  syncBackendAuth,
  useAccount,
} from '../AccountAuth/AccountAuth.ts'
import { getAuthBackendUrl } from '../AuthBackendUrl/AuthBackendUrl.ts'
import {
  approveCloudflareMachine,
  getCloudflareConnectionsUrl,
  getCloudflareStatus,
  getCloudflareZones,
} from '../CloudflareConnections/CloudflareConnections.ts'
import { configure } from '../Configure/Configure.ts'
import { handleAuthCallback } from '../HandleAuthCallback/HandleAuthCallback.ts'
import { handleMessagePort } from '../HandleMessagePort/HandleMessagePort.ts'
import {
  clear,
  consumeNextLoginResponse,
  consumeNextRefreshResponse,
  hasPendingMockLoginResponse,
  hasPendingMockRefreshResponse,
  setNextLoginResponse,
  setNextRefreshResponse,
} from '../MockBackendAuth/MockBackendAuth.ts'

export const commandMap = {
  'Auth.approveCloudflareMachine': approveCloudflareMachine,
  'Auth.clearMocks': clear,
  'Auth.configure': configure,
  'Auth.consumeNextLoginResponse': consumeNextLoginResponse,
  'Auth.consumeNextRefreshResponse': consumeNextRefreshResponse,
  'Auth.disconnectConnectedAccount': disconnectConnectedAccount,
  'Auth.getAccessToken': getAccessToken,
  'Auth.getAccounts': getAccounts,
  'Auth.getBackendUrl': getAuthBackendUrl,
  'Auth.getCloudflareConnectionsUrl': getCloudflareConnectionsUrl,
  'Auth.getCloudflareStatus': getCloudflareStatus,
  'Auth.getCloudflareZones': getCloudflareZones,
  'Auth.getConnectedAccounts': getConnectedAccounts,
  'Auth.handleCallback': handleAuthCallback,
  'Auth.hasPendingMockLoginResponse': hasPendingMockLoginResponse,
  'Auth.hasPendingMockRefreshResponse': hasPendingMockRefreshResponse,
  'Auth.initialize': initialize,
  'Auth.login': login,
  'Auth.logout': logout,
  'Auth.removeAccount': removeAccount,
  'Auth.setNextLoginResponse': setNextLoginResponse,
  'Auth.setNextRefreshResponse': setNextRefreshResponse,
  'Auth.syncBackendAuth': syncBackendAuth,
  'Auth.useAccount': useAccount,
  'HandleMessagePort.handleMessagePort': handleMessagePort,
  initialize: (_: string, port: MessagePort): Promise<void> => handleMessagePort(port, RpcId.RendererWorker),
}
