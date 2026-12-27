/// <reference types="vite/client" />

declare module '*.glb?inline' {
  const src: string
  export default src
}

interface ImportMetaEnv {
  readonly VITE_WEB_APP_URL?: string
  readonly VITE_DMG_ARM64_URL?: string
  readonly VITE_DMG_X64_URL?: string
  readonly VITE_WIN_X64_URL?: string
}
