import type { ImageStyle, TextStyle, ViewStyle } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { makeStyles } from '@/src/context/ThemeContext'

type Theme = Parameters<Parameters<typeof makeStyles>[0]>[0]
type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle }

/**
 * Same as makeStyles, but the owner / admin screens get the app's off-white and black
 * palette: neutral surfaces, ink text, and black primary buttons.
 */
export function makeAdminStyles<T extends NamedStyles<T> | NamedStyles<unknown>>(
  factory: (theme: Theme) => T & NamedStyles<unknown>,
): () => T {
  return makeStyles<T>((theme) => {
    const paper = paperColors(theme.mode)
    return factory({
      ...theme,
      colors: {
        ...theme.colors,
        surface0: paper.page,
        surface1: paper.chip,
        surface2: paper.card,
        border: paper.line,
        textPrimary: paper.ink,
        textSecondary: paper.muted,
        textMuted: paper.muted,
        primary: paper.ink,
        primarySoft: paper.chip,
        pillBorder: paper.line,
      },
    })
  })
}
