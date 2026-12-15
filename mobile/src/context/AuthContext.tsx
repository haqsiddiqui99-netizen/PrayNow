import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchMyAdminChanges, fetchMyAdminRequest, login as apiLogin, onSessionExpired, pingActivity, register as apiRegister } from '@/src/services/api'
import {
  clearAuthSession,
  getGuestSession,
  getStoredUser,
  saveAuthSession,
  saveGuestSession,
  type AppUser,
} from '@/src/services/authStorage'

interface AuthContextValue {
  user: AppUser | null
  isGuest: boolean
  isAuthenticated: boolean
  isReady: boolean
  login: (mobile: string, password: string) => Promise<AppUser>
  register: (name: string, mobile: string, password: string) => Promise<AppUser>
  continueAsGuest: () => Promise<void>
  logout: () => Promise<void>
  adoptSession: (token: string, user: AppUser) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [isGuest, setIsGuest] = useState(false)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const [storedUser, guest] = await Promise.all([getStoredUser(), getGuestSession()])
        if (storedUser) setUser(storedUser)
        else if (guest) setIsGuest(true)
      } finally {
        setIsReady(true)
      }
    })()
  }, [])

  // Lets the owner's Users dashboard see who is active, on which device and app version.
  const signedInId = user?.id ?? null
  useEffect(() => {
    if (!signedInId) return
    void pingActivity(Platform.OS, Constants.expoConfig?.version ?? '').catch(() => {})
  }, [signedInId])

  const login = useCallback(async (mobile: string, password: string) => {
    const { token, user: loggedIn } = await apiLogin(mobile, password)
    await saveAuthSession(token, loggedIn)
    setUser(loggedIn)
    setIsGuest(false)
    return loggedIn
  }, [])

  const register = useCallback(async (name: string, mobile: string, password: string) => {
    const { token, user: registered } = await apiRegister(name, mobile, password)
    await saveAuthSession(token, registered)
    setUser(registered)
    setIsGuest(false)
    return registered
  }, [])

  const continueAsGuest = useCallback(async () => {
    await saveGuestSession()
    setUser(null)
    setIsGuest(true)
  }, [])

  const logout = useCallback(async () => {
    await clearAuthSession()
    setUser(null)
    setIsGuest(false)
  }, [])

  /** Swaps in a session the server just issued, e.g. after the owner approves an admin request. */
  const adoptSession = useCallback(async (token: string, next: AppUser) => {
    await saveAuthSession(token, next)
    setUser(next)
    setIsGuest(false)
  }, [])

  // The role is baked into the token, so an approval made while the app was closed only shows after this check.
  const everydayUserId = user?.role === 'app_user' ? user.id : null
  useEffect(() => {
    if (!everydayUserId) return
    void fetchMyAdminRequest()
      .then((result) => {
        if (result.token && result.user) return adoptSession(result.token, result.user)
      })
      .catch(() => undefined)
  }, [everydayUserId, adoptSession])

  // A mosque admin may have been removed, stepped down, or moved to a new login number while away.
  const managerUserId = user?.role === 'mosque_manager' ? user.id : null
  useEffect(() => {
    if (!managerUserId) return
    void fetchMyAdminChanges()
      .then((result) => {
        if (result.signOut) return logout()
        if (result.token && result.user) return adoptSession(result.token, result.user)
      })
      .catch(() => undefined)
  }, [managerUserId, adoptSession, logout])

  // An expired or rejected token signs the user out so they can log in again.
  useEffect(() => onSessionExpired(() => void logout()), [logout])

  const value = useMemo(
    () => ({
      user,
      isGuest,
      isAuthenticated: user !== null || isGuest,
      isReady,
      login,
      register,
      continueAsGuest,
      logout,
      adoptSession,
    }),
    [user, isGuest, isReady, login, register, continueAsGuest, logout, adoptSession],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
