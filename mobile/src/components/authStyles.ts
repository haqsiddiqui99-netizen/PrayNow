import { Platform } from 'react-native'
import { makeStyles } from '@/src/context/ThemeContext'

/** Shared by the sign-in page and the forgot-password steps. */
export const AUTH_PALETTE = {
  light: {
    page: '#F7F4EE',
    ink: '#1A1814',
    muted: '#6E675F',
    soft: '#A39B92',
    line: 'rgba(26,24,20,0.16)',
    button: '#1A1814',
    buttonText: '#F7F4EE',
  },
  dark: {
    page: '#0B1020',
    ink: '#EEF1FA',
    muted: '#BDC7E3',
    soft: '#9DA9CC',
    line: 'rgba(238,241,250,0.2)',
    button: '#EEF1FA',
    buttonText: '#0F1F2E',
  },
} as const

export const useAuthStyles = makeStyles(({ mode }) => {
  const c = AUTH_PALETTE[mode]
  const webInput = Platform.OS === 'web' ? { outlineWidth: 0 } : null

  return {
    page: { flex: 1, backgroundColor: c.page },
    flex: { flex: 1 },
    content: {
      flexGrow: 1,
      paddingHorizontal: 28,
      maxWidth: 440,
      width: '100%',
      alignSelf: 'center',
    },
    brand: {
      fontFamily: 'Newsreader_600SemiBold',
      fontSize: 46,
      letterSpacing: -0.8,
      color: c.ink,
      textAlign: 'center',
    },
    tagline: {
      fontFamily: 'Figtree_400Regular',
      fontSize: 14,
      lineHeight: 20,
      color: c.muted,
      textAlign: 'center',
      marginTop: 8,
    },
    modes: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 28,
      marginTop: 36,
      marginBottom: 8,
    },
    modeBtn: { alignItems: 'center', paddingVertical: 6 },
    modeText: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 15,
      color: c.soft,
    },
    modeTextActive: { color: c.ink },
    modeRule: {
      marginTop: 6,
      height: 1,
      width: 22,
      backgroundColor: 'transparent',
    },
    modeRuleActive: { backgroundColor: c.ink },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.line,
      minHeight: 54,
      marginTop: 8,
    },
    prefix: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 16,
      color: c.ink,
      marginRight: 10,
    },
    input: {
      flex: 1,
      fontFamily: 'Figtree_400Regular',
      fontSize: 16,
      color: c.ink,
      paddingVertical: 14,
      borderWidth: 0,
      backgroundColor: 'transparent',
      ...webInput,
    },
    showText: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 13,
      color: c.muted,
      marginLeft: 8,
    },
    error: {
      fontFamily: 'Figtree_500Medium',
      color: '#A33B32',
      fontSize: 13,
      lineHeight: 18,
      marginTop: 14,
    },
    primaryBtn: {
      backgroundColor: c.button,
      borderRadius: 999,
      minHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 28,
    },
    primaryBtnText: {
      fontFamily: 'Figtree_600SemiBold',
      fontSize: 16,
      color: c.buttonText,
    },
    forgot: {
      alignSelf: 'flex-end',
      paddingVertical: 8,
      marginTop: 6,
    },
    guestBtn: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    guestText: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
      color: c.muted,
    },
    btnDisabled: { opacity: 0.65 },
    demoLink: {
      alignSelf: 'center',
      marginTop: 18,
      paddingVertical: 6,
    },
    demoLinkText: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 13,
      color: c.ink,
      textDecorationLine: 'underline',
    },
    demoList: { marginTop: 8 },
    demoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.line,
    },
    demoName: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
      color: c.ink,
    },
    demoMeta: {
      fontFamily: 'Figtree_400Regular',
      fontSize: 13,
      color: c.muted,
    },
  }
})
