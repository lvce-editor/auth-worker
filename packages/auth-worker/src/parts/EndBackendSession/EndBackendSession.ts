import { getBackendLogoutUrl } from '../GetBackendLogoutUrl/GetBackendLogoutUrl.ts'

// Clears the backend login cookie. Failures are reported, because the remaining cookie would sign the user in again.
export const endBackendSession = async (backendUrl: string): Promise<void> => {
  const response = await fetch(getBackendLogoutUrl(backendUrl), {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
    },
    method: 'POST',
  })
  if (!response.ok) {
    throw new Error(`Unable to sign out (${response.status}).`)
  }
}
