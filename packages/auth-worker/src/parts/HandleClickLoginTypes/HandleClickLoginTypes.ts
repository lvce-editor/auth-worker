export interface LoginOptions {
  readonly authUseRedirect?: boolean
  readonly backendUrl: string
  readonly platform: number
  readonly selectAccount?: boolean
}

export interface LoginResult {
  readonly authAccessToken?: string
  readonly authAccessTokenExpiresAt?: number
  readonly authClientId?: string
  readonly authCode?: string
  readonly authCodeVerifier?: string
  readonly authErrorMessage: string
  readonly authRefreshToken?: string
  readonly userName?: string | undefined
  readonly userState: 'loggedOut' | 'loggingIn' | 'loggedIn'
  readonly userSubscriptionPlan?: string | undefined
  readonly userSubscriptionStatus?: string | undefined
  readonly userUsedTokens?: number | undefined
}
