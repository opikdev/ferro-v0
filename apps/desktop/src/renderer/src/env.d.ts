import type { FerroApi } from '../../shared/api'

declare global {
  interface Window {
    readonly ferro: FerroApi
  }
}
