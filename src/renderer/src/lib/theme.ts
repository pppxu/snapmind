const key = 'snapmind.theme'
export type Theme = 'system' | 'light' | 'dark'
export function currentTheme(): Theme {
  const stored = localStorage.getItem(key)
  return stored === 'light' || stored === 'dark' ? stored : 'system'
}
function applyTheme() {
  document.documentElement.dataset.theme = currentTheme()
}
export function setTheme(theme: Theme) {
  localStorage.setItem(key, theme)
  applyTheme()
}
applyTheme()
window.addEventListener('storage', (event) => {
  if (!event.key || event.key === key) applyTheme()
})
