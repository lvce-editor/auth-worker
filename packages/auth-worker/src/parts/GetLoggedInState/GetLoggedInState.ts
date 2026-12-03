import type { LoginResult } from '../HandleClickLoginTypes/HandleClickLoginTypes.ts'
import type { LoginResponse } from '../LoginResponse/LoginResponse.ts'

type ExistingLoginDetails = Pick<LoginResult, 'userName' | 'userSubscriptionPlan' | 'userSubscriptionStatus' | 'userUsedTokens'>

export const getLoggedInState = (state: ExistingLoginDetails, response: LoginResponse): LoginResult => {
  const accessToken = typeof response.accessToken === 'string' ? response.accessToken : ''
  const refreshToken = typeof response.refreshToken === 'string' ? response.refreshToken : ''
  return {
    ...state,
    authAccessToken: accessToken,
    authErrorMessage: '',
    authRefreshToken: refreshToken,
    userName: typeof response.userName === 'string' ? response.userName : state.userName,
    userState: accessToken ? 'loggedIn' : 'loggedOut',
    userSubscriptionPlan: typeof response.subscriptionPlan === 'string' ? response.subscriptionPlan : state.userSubscriptionPlan,
    userSubscriptionStatus: typeof response.subscriptionStatus === 'string' ? response.subscriptionStatus : state.userSubscriptionStatus,
    userUsedTokens: typeof response.usedTokens === 'number' ? response.usedTokens : state.userUsedTokens,
  }
}
