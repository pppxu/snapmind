export const appIcons = ['cat', 'bunny', 'dog'] as const
export type AppIcon = (typeof appIcons)[number]

export function isAppIcon(value: unknown): value is AppIcon {
  return appIcons.some((id) => id === value)
}
