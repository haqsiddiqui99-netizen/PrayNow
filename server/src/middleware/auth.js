import dotenv from 'dotenv'
import jwt from 'jsonwebtoken'
import { getPool } from '../db/pool.js'
import { touchUser } from '../services/appUsers.js'

dotenv.config()

const DEV_SECRET = 'praynow-dev-secret-change-me'
const JWT_SECRET = process.env.JWT_SECRET || DEV_SECRET

if (process.env.NODE_ENV === 'production') {
  const secret = process.env.JWT_SECRET || ''
  if (secret.length < 32 || secret === DEV_SECRET) {
    console.error('Refusing to start: set JWT_SECRET to a random string of at least 32 characters.')
    process.exit(1)
  }
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, name: user.full_name },
    JWT_SECRET,
    { expiresIn: '7d' },
  )
}

export function authMiddleware(req, res, next) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET)
    // Fire and forget: activity tracking must never slow down or break a request.
    touchUser(getPool(), req.user.sub).catch(() => {})
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid token' })
  }
}

/**
 * Populates req.user when a valid token is present but still allows anonymous
 * callers through, for routes whose visibility depends on the resource itself.
 */
export function optionalAuthMiddleware(req, _res, next) {
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(header.slice(7), JWT_SECRET)
    } catch {
      // An unusable token is treated the same as no token at all.
    }
  }
  next()
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' })
    }
    next()
  }
}
