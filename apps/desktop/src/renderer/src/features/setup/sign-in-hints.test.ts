import { describe, expect, it } from 'vitest'

import { signInHints } from './sign-in-hints'

describe('sign-in hints', () => {
  it('finds the page to open, past colours', () => {
    const output =
      'Opening browser…\r\n\x1b[2mIf it didn’t open, visit:\x1b[0m https://claude.ai/oauth/authorize?code=true&state=a1\r\n'
    expect(signInHints(output)).toEqual({
      url: 'https://claude.ai/oauth/authorize?code=true&state=a1',
      code: null,
    })
  })

  it('finds a device code to type', () => {
    expect(signInHints('Go to https://auth.example.com/device and enter K7QF-9PLM\n')).toEqual({
      url: 'https://auth.example.com/device',
      code: 'K7QF-9PLM',
    })
  })

  it('takes no code from inside the address', () => {
    const url = 'https://accounts.google.com/o/oauth2/auth?code_challenge=AB12-CD34E&state=x'
    expect(signInHints(`Open the following link to authenticate the ACP server: ${url}\n`)).toEqual(
      { url, code: null },
    )
  })

  it('finds nothing in plain progress', () => {
    expect(signInHints('Waiting for sign-in…')).toEqual({ url: null, code: null })
  })
})
