import type { LoginResult } from '../HandleClickLoginTypes/HandleClickLoginTypes.ts'
import { getBackendRefreshUrl } from '../GetBackendRefreshUrl/GetBackendRefreshUrl.ts'
import { parseBackendAuthResponse } from '../ParseBackendAuthResponse/ParseBackendAuthResponse.ts'

const defaultErrorMessage = 'Backend authentication failed.'

const getPayload = async (response: Response): Promise<unknown> => {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

// Gets an access token for the backend login cookie. Returns undefined when the browser is not logged in.
export const refreshBackendSession = async (backendUrl: string): Promise<LoginResult | undefined> => {
  const response = await fetch(getBackendRefreshUrl(backendUrl), {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
    },
    method: 'POST',
  })
  if (response.status === 401 || response.status === 403) {
    return undefined
  }
  const parsed = parseBackendAuthResponse(await getPayload(response))
  if (!response.ok || parsed.authErrorMessage) {
    throw new Error(parsed.authErrorMessage || defaultErrorMessage)
  }
  return parsed.authAccessToken ? parsed : undefined
}
