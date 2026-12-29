const RE_CALLBACK_PATH = /\/auth\/callback(?:\.html|\/)?$/

const callbackSearchParams = ['code', 'state', 'error', 'error_description']

export const getSafeReturnUrl = (value: string, callbackHref: string): string => {
  const callbackUrl = new URL(callbackHref)
  const basePath = RE_CALLBACK_PATH.test(callbackUrl.pathname) ? callbackUrl.pathname.replace(RE_CALLBACK_PATH, '') : ''
  const fallbackUrl = `${callbackUrl.origin}${basePath}/`
  if (!value || !URL.canParse(value, callbackHref)) {
    return fallbackUrl
  }
  const url = new URL(value, callbackHref)
  // Returning to the callback page would start the callback again.
  if (url.origin !== callbackUrl.origin || RE_CALLBACK_PATH.test(url.pathname)) {
    return fallbackUrl
  }
  for (const key of callbackSearchParams) {
    url.searchParams.delete(key)
  }
  return url.href
}
