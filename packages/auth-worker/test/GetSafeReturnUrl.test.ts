import { expect, test } from '@jest/globals'
import { getSafeReturnUrl } from '../src/parts/GetSafeReturnUrl/GetSafeReturnUrl.ts'

const callbackHref = 'https://lvce-editor.github.io/lvce-editor/auth/callback?code=code-1&state=state-1'
const fallbackUrl = 'https://lvce-editor.github.io/lvce-editor/'

test('returns to the original page, query and hash', () => {
  expect(getSafeReturnUrl('https://lvce-editor.github.io/lvce-editor/settings?tab=accounts#current', callbackHref)).toBe(
    'https://lvce-editor.github.io/lvce-editor/settings?tab=accounts#current',
  )
})

test.each(['', 'https://attacker.example/path', '//attacker.example/path', 'javascript:alert(1)', 'https://'])(
  'falls back to the deployment base path for %j',
  (value) => {
    expect(getSafeReturnUrl(value, callbackHref)).toBe(fallbackUrl)
  },
)

test('removes auth callback parameters', () => {
  expect(
    getSafeReturnUrl('https://lvce-editor.github.io/lvce-editor/?code=old&state=old&error=a&error_description=b&keep=yes#editor', callbackHref),
  ).toBe('https://lvce-editor.github.io/lvce-editor/?keep=yes#editor')
})

test.each(['/lvce-editor/auth/callback', '/lvce-editor/auth/callback.html', '/lvce-editor/auth/callback/'])('does not return to %s', (path) => {
  expect(getSafeReturnUrl(`https://lvce-editor.github.io${path}`, callbackHref)).toBe(fallbackUrl)
})

test.each([
  ['https://app.example/auth/callback', 'https://app.example/'],
  ['https://app.example/auth/callback.html', 'https://app.example/'],
  ['https://app.example/prefix/auth/callback/', 'https://app.example/prefix/'],
  ['https://app.example/other', 'https://app.example/'],
])('uses the base path of %s', (href, expected) => {
  expect(getSafeReturnUrl('', href)).toBe(expected)
})
