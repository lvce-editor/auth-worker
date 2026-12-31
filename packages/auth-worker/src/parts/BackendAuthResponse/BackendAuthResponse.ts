export interface BackendAuthResponse {
  readonly accessToken?: string
  readonly accessTokenExpiresAt?: number
  readonly error?: string
  readonly refreshToken?: string
  readonly subscriptionPlan?: string
  readonly subscriptionStatus?: string
  readonly usedTokens?: number
  readonly user?: {
    readonly displayName?: string
  }
  readonly userName?: string
}
