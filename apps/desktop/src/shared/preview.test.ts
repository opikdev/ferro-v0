import { describe, expect, it } from 'vitest'

import { isWebAddress, readAddress, searchEngineOf, shownAddress } from './preview'

const CURRENT = 'http://localhost:5173/settings?tab=theme'

function read(typed: string, current: string | null = CURRENT) {
  return readAddress(typed, current, 'duckduckgo')
}

describe('preview addresses', () => {
  it('shows web pages only', () => {
    expect(isWebAddress('http://localhost:5173/')).toBe(true)
    expect(isWebAddress('https://example.com/')).toBe(true)
    expect(isWebAddress('file:///etc/hosts')).toBe(false)
    expect(isWebAddress('javascript:alert(1)')).toBe(false)
    expect(isWebAddress('about:blank')).toBe(false)
    expect(isWebAddress('not a url')).toBe(false)
  })

  it('opens what the user typed as an address', () => {
    expect(read('/login')).toBe('http://localhost:5173/login')
    expect(read('/login', null)).toBeNull()
    expect(read('/login', 'about:blank')).toBeNull()
    expect(read('localhost:3000/a')).toBe('http://localhost:3000/a')
    expect(read('localhost')).toBe('http://localhost/')
    expect(read('app.localhost:5173')).toBe('http://app.localhost:5173/')
    expect(read('127.0.0.1:8000')).toBe('http://127.0.0.1:8000/')
    expect(read('192.168.1.5:3000')).toBe('https://192.168.1.5:3000/')
    expect(read('devbox:8080')).toBe('https://devbox:8080/')
    expect(read('https://localhost:8443')).toBe('https://localhost:8443/')
    expect(read('example.com')).toBe('https://example.com/')
    expect(read('http://example.com')).toBe('http://example.com/')
    expect(read('https://docs.rs/x')).toBe('https://docs.rs/x')
    expect(read('file:///etc/hosts')).toBeNull()
    expect(read('  ')).toBeNull()
  })

  it('searches for words', () => {
    expect(readAddress('react docs', null, 'duckduckgo')).toBe(
      'https://duckduckgo.com/?q=react%20docs',
    )
    expect(readAddress('weather', null, 'google')).toBe('https://www.google.com/search?q=weather')
    expect(readAddress('what is cnn.com', null, 'kagi')).toBe(
      'https://kagi.com/search?q=what%20is%20cnn.com',
    )
    expect(readAddress('a&b=c', null, 'bing')).toBe('https://www.bing.com/search?q=a%26b%3Dc')
  })

  it('knows a page of search results', () => {
    expect(searchEngineOf('https://duckduckgo.com/?q=react%20docs')?.name).toBe('DuckDuckGo')
    expect(searchEngineOf('https://www.google.com/search?q=x')?.name).toBe('Google')
    expect(searchEngineOf('https://duckduckgo.com/about')).toBeNull()
    expect(searchEngineOf('http://localhost:5173/?q=x')).toBeNull()
  })

  it('shows addresses without the scheme', () => {
    expect(shownAddress(CURRENT)).toBe('localhost:5173/settings?tab=theme')
    expect(shownAddress('http://localhost:5173/')).toBe('localhost:5173')
    expect(shownAddress('https://example.com/a')).toBe('example.com/a')
    expect(shownAddress('about:blank')).toBe('')
  })
})
