// No URL or saved preference grants an account connection.
export const linked = false
export const publicDesk = false
export const ephemeral = false
export const classicStart = typeof location !== 'undefined' && location.pathname === '/demo'
export function deviceStorage(tab = false) {
  return tab ? window.sessionStorage : window.localStorage
}
