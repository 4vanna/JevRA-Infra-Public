export type ReleaseArch = 'arm64' | 'x64' | 'win-x64'

export interface AppRelease {
  arch: ReleaseArch
  label: string
  chip: string
  filename: string
  version: string
  size: string
  minOs: string
  sha256: string
  downloadUrl: string
}

/* 4vanna/JevRA-Client GitHub Release v1.0.0 실제 산출물 기준 */
export const DMG_RELEASES: Record<ReleaseArch, AppRelease> = {
  arm64: {
    arch: 'arm64',
    label: 'Apple Silicon',
    chip: 'M1 · M2 · M3 · M4',
    filename: 'JevRA-1.0.0-mac-arm64.dmg',
    version: 'v1.0.0',
    size: '118 MB',
    minOs: 'macOS 13 Ventura 이상',
    sha256: '32481d933b38541247323450685378eccee717f8762dfc14df2e0530e1b5131a',
    downloadUrl: import.meta.env.VITE_DMG_ARM64_URL || '/downloads/JevRA-1.0.0-mac-arm64.dmg',
  },
  x64: {
    arch: 'x64',
    label: 'Intel',
    chip: 'Intel 프로세서',
    filename: 'JevRA-1.0.0-mac-x64.dmg',
    version: 'v1.0.0',
    size: '125 MB',
    minOs: 'macOS 13 Ventura 이상',
    sha256: '4472c32780b1320a56e6543d334f8030db5beb61b171d3004f71ba34bdf0fe83',
    downloadUrl: import.meta.env.VITE_DMG_X64_URL || '/downloads/JevRA-1.0.0-mac-x64.dmg',
  },
  'win-x64': {
    arch: 'win-x64',
    label: 'Windows',
    chip: 'Windows x64',
    filename: 'JevRA-1.0.0-win-x64.exe',
    version: 'v1.0.0',
    size: '119 MB',
    minOs: 'Windows 10/11 (64비트)',
    sha256: 'a8018b37eb802fc719a575ce6fd304c46d0fc387cb7eb15a3ade71d34015b827',
    downloadUrl: import.meta.env.VITE_WIN_X64_URL || '/downloads/JevRA-1.0.0-win-x64.exe',
  },
}

export const WEB_APP_URL: string = import.meta.env.VITE_WEB_APP_URL || 'https://jevra.example.com'
export const WEB_APP_HOST = WEB_APP_URL.replace(/^https?:\/\//, '').replace(/\/$/, '')
