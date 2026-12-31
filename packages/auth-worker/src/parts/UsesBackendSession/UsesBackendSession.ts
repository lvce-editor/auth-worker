import { getUseNativeAuth } from '../AuthPlatform/AuthPlatform.ts'

// Whether the backend serves the editor itself, for example at https://lvce-editor.dev/chat.
// The editor then shares the login cookie of the backend pages. Native logins do not set that cookie.
export const usesBackendSession = (backendUrl: string): boolean => {
  // location is missing outside browser and worker contexts, for example in Node.js
  const location = globalThis.location as WorkerLocation | undefined
  if (!backendUrl || !location || getUseNativeAuth()) {
    return false
  }
  return location.origin === new URL(backendUrl).origin
}
