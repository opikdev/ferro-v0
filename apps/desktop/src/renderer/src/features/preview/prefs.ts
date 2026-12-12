import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { showInfo } from '@/features/notices/show'

import { DEFAULT_SEARCH_ENGINE, type SearchEngine } from '../../../../shared/preview'

/** How every Browser card behaves; set in Settings. */
export interface BrowserPrefs {
  /** Where words typed in the address field are searched for. */
  searchEngine: SearchEngine
}

const STORAGE_KEY = 'ferro.browser'

export const useBrowserPrefs = create<BrowserPrefs>()(
  persist((): BrowserPrefs => ({ searchEngine: DEFAULT_SEARCH_ENGINE }), { name: STORAGE_KEY }),
)

export function setSearchEngine(searchEngine: SearchEngine): void {
  useBrowserPrefs.setState({ searchEngine })
}

/** Signs out of every site in the Browser, forgetting their cookies, storage and cache. */
export async function clearBrowserData(): Promise<void> {
  await window.ferro.preview.clearSiteData()
  showInfo('Cleared every site’s cookies and storage')
}
