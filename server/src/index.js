import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import publicRoutes from './routes/public.js'
import adminRoutes from './routes/admin.js'
import meRoutes from './routes/me.js'
import halalRoutes from './routes/halal.js'
import adminAccessRoutes from './routes/adminAccess.js'
import adminUsersRoutes from './routes/adminUsers.js'
import feedbackRoutes from './routes/feedback.js'
import donationRoutes from './routes/donations.js'
import announcementRoutes from './routes/announcements.js'
import { pruneAnnouncements } from './services/mosqueAnnouncements.js'
import { announceStartedNeeds } from './services/mosqueNeeds.js'
import { pruneProofs, pruneScreenshots } from './services/mosqueDonations.js'
import passwordResetRoutes from './routes/passwordResets.js'
import eidRoutes from './routes/eid.js'
import certificateRoutes from './routes/certificates.js'
import dailyCardRoutes from './routes/dailyCards.js'
import mosqueReachRoutes from './routes/mosqueReach.js'
import { tellAzanReach, tellFridayWeek } from './services/mosqueReach.js'
import imamQuestionRoutes from './routes/imamQuestions.js'
import { pruneQuestions } from './services/imamQuestions.js'
import nikahRoutes from './routes/nikah.js'
import { pruneNikah, remindNikah } from './services/nikah.js'
import classRoutes from './routes/classes.js'
import { pruneClassRequests, remindClasses } from './services/classes.js'
import appProblemRoutes from './routes/appProblems.js'
import { pruneProblems } from './services/appProblems.js'
import mosquePinRoutes from './routes/mosquePins.js'
import boardTimesRoutes from './routes/boardTimes.js'
import mapLinkRoutes from './routes/mapLink.js'
import roadRoutes from './routes/roads.js'
import mosqueSetupRoutes from './routes/mosqueSetup.js'
import timesCheckRoutes from './routes/timesCheck.js'
import { remindOldTimes } from './services/timesCheck.js'
import ramadanBoardRoutes from './routes/ramadanBoard.js'
import { pruneOffers, remindIftar } from './services/iftarOffers.js'
import { pruneItikaf } from './services/ramadanBoard.js'
import mosqueSheetRoutes from './routes/mosqueSheet.js'
import { ensureDatabaseReady } from './db/ensureReady.js'
import { isMemoryDatabase, withClient } from './db/pool.js'

dotenv.config()

function parseAllowedOrigins() {
  const raw = process.env.CLIENT_ORIGIN || ''
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

const allowedOrigins = parseAllowedOrigins()

const app = express()
const port = Number(process.env.PORT || 5000)

if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1)

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  // OpenStreetMap refuses map pictures to sites that hide who is asking. Only the site's address is sent.
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}))

const limitJson = { standardHeaders: true, legacyHeaders: false }
const authLimiter = rateLimit({
  ...limitJson,
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { error: 'Too many attempts. Try again in a few minutes.' },
})
const chatLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 1000,
  limit: 12,
  message: { error: 'Too many chat requests. Please wait a moment.' },
})
const deleteLimiter = rateLimit({
  ...limitJson,
  windowMs: 15 * 60 * 1000,
  limit: 8,
  skip: (req) => req.method !== 'DELETE' || (req.path !== '/' && req.path !== ''),
  message: { error: 'Too many attempts. Try again in a few minutes.' },
})
// Only sending a request counts; the app checks the request's status freely.
const adminRequestLimiter = rateLimit({
  ...limitJson,
  windowMs: 24 * 60 * 60 * 1000,
  limit: 5,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests today. Please try again tomorrow.' },
})
const adminChangeLimiter = rateLimit({
  ...limitJson,
  windowMs: 24 * 60 * 60 * 1000,
  limit: 10,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests today. Please try again tomorrow.' },
})
const passwordLimiter = rateLimit({
  ...limitJson,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many attempts. Try again in a few minutes.' },
})
// Many people may ask over the same mosque Wi-Fi.
const itikafLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests. Please try again in an hour.' },
})
const iftarLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests. Please try again in an hour.' },
})
const questionLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 20,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests. Please try again in an hour.' },
})
const halalLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 1000,
  limit: 60,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Too many requests. Please wait a moment.' },
})

const roadLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 1000,
  limit: 90,
  message: { error: 'Too many requests. Please wait a moment.' },
})

const mapLinkLimiter = rateLimit({
  ...limitJson,
  windowMs: 15 * 60 * 1000,
  limit: 40,
  message: { error: 'Too many requests. Please try again in a few minutes.' },
})

const problemLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 60,
  message: { error: 'Too many reports. Please try again in an hour.' },
})

const recordsLimiter = rateLimit({
  ...limitJson,
  windowMs: 15 * 60 * 1000,
  limit: 300,
  message: { error: 'Too many requests. Please try again in a few minutes.' },
})

const feedbackLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 20,
  message: { error: 'Too many messages. Please try again in an hour.' },
})

const resetRequestLimiter = rateLimit({
  ...limitJson,
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: { error: 'Too many requests. Please try again in an hour.' },
})

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true)
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true)
    }
    if (allowedOrigins.includes(origin)) return callback(null, true)
    callback(new Error('Not allowed by CORS'))
  },
  credentials: true,
}))

app.use('/api/login', authLimiter)
app.use('/api/register', authLimiter)
app.use('/api/chat', chatLimiter)
app.use('/api/me', deleteLimiter)
app.use('/api/me/password', passwordLimiter)
app.use('/api/me/records', recordsLimiter)
app.use('/api/password-reset/request', resetRequestLimiter)
app.use('/api/password-reset/complete', passwordLimiter)
app.use('/api/halal', halalLimiter)
app.use('/api/itikaf', itikafLimiter)
app.use('/api/iftar', iftarLimiter)
app.use('/api/me/questions', questionLimiter)
app.use('/api/feedback', feedbackLimiter)
app.use('/api/app-problems', problemLimiter)
app.use('/api/road-distances', roadLimiter)
app.use('/api/map-link', mapLinkLimiter)
app.use('/api/me/admin-request', adminRequestLimiter)
app.use('/api/me/admin-changes', adminChangeLimiter)

app.use(express.json({ limit: '10mb' }))

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'praynow-api',
    database: isMemoryDatabase() ? 'memory' : 'postgres',
    production: !isMemoryDatabase() && process.env.NODE_ENV === 'production',
  })
})

app.use('/api', publicRoutes)
app.use('/api', adminRoutes)
app.use('/api', meRoutes)
app.use('/api', halalRoutes)
app.use('/api', adminAccessRoutes)
app.use('/api', adminUsersRoutes)
app.use('/api', feedbackRoutes)
app.use('/api', donationRoutes)
app.use('/api', announcementRoutes)
app.use('/api', mosqueSheetRoutes)
app.use('/api', passwordResetRoutes)
app.use('/api', eidRoutes)
app.use('/api', ramadanBoardRoutes)
app.use('/api', mosqueSetupRoutes)
app.use('/api', timesCheckRoutes)
app.use('/api', roadRoutes)
app.use('/api', mapLinkRoutes)
app.use('/api', mosquePinRoutes)
app.use('/api', boardTimesRoutes)
app.use('/api', appProblemRoutes)
app.use('/api', classRoutes)
app.use('/api', nikahRoutes)
app.use('/api', imamQuestionRoutes)
app.use('/api', mosqueReachRoutes)
app.use('/api', certificateRoutes)
app.use('/api', dailyCardRoutes)

app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: 'Internal server error' })
})

await ensureDatabaseReady()

const host = process.env.HOST || '0.0.0.0'
const server = app.listen(port, host, () => {
  const mode = isMemoryDatabase() ? ' (in-memory DB)' : ''
  console.log(`PrayNow API running on http://localhost:${port}${mode}`)
  if (host === '0.0.0.0') {
    console.log(`  LAN: use http://<your-pc-ip>:${port} from phone (same Wi-Fi)`)
  }
  // The privacy page promises payment screenshots go 30 days after the mosque decides, so check daily.
  const clearScreenshots = () =>
    withClient(async (client) => {
      await pruneScreenshots(client)
      await pruneProofs(client)
    }).catch((err) => console.warn('Screenshot clean-up failed:', err instanceof Error ? err.message : err))
  void clearScreenshots()
  setInterval(clearScreenshots, 24 * 60 * 60 * 1000).unref()
  const clearItikaf = () =>
    withClient(pruneItikaf).catch((err) => console.warn('Itikaf clean-up failed:', err instanceof Error ? err.message : err))
  void clearItikaf()
  setInterval(clearItikaf, 24 * 60 * 60 * 1000).unref()
  const clearOffers = () =>
    withClient(pruneOffers).catch((err) => console.warn('Iftar offer clean-up failed:', err instanceof Error ? err.message : err))
  void clearOffers()
  setInterval(clearOffers, 24 * 60 * 60 * 1000).unref()
  const iftarReminders = () =>
    withClient((client) => remindIftar(client)).catch((err) => console.warn('Iftar reminder failed:', err instanceof Error ? err.message : err))
  void iftarReminders()
  setInterval(iftarReminders, 60 * 60 * 1000).unref()
  const clearQuestions = () =>
    withClient((client) => pruneQuestions(client)).catch((err) => console.warn('Question clean-up failed:', err instanceof Error ? err.message : err))
  void clearQuestions()
  setInterval(clearQuestions, 24 * 60 * 60 * 1000).unref()
  const clearProblems = () =>
    withClient(pruneProblems).catch((err) => console.warn('Problem clean-up failed:', err instanceof Error ? err.message : err))
  void clearProblems()
  setInterval(clearProblems, 24 * 60 * 60 * 1000).unref()
  const clearClassRequests = () =>
    withClient(pruneClassRequests).catch((err) => console.warn('Class request clean-up failed:', err instanceof Error ? err.message : err))
  void clearClassRequests()
  setInterval(clearClassRequests, 24 * 60 * 60 * 1000).unref()
  const clearNikah = () =>
    withClient((client) => pruneNikah(client)).catch((err) => console.warn('Nikah clean-up failed:', err instanceof Error ? err.message : err))
  void clearNikah()
  setInterval(clearNikah, 24 * 60 * 60 * 1000).unref()
  const nikahReminders = () =>
    withClient((client) => remindNikah(client)).catch((err) => console.warn('Nikah reminder failed:', err instanceof Error ? err.message : err))
  void nikahReminders()
  setInterval(nikahReminders, 60 * 60 * 1000).unref()
  const askClasses = () =>
    withClient((client) => remindClasses(client)).catch((err) => console.warn('Class reminder failed:', err instanceof Error ? err.message : err))
  void askClasses()
  setInterval(askClasses, 60 * 60 * 1000).unref()
  const remindTimes = () =>
    withClient((client) => remindOldTimes(client)).catch((err) => console.warn('Times reminder failed:', err instanceof Error ? err.message : err))
  void remindTimes()
  setInterval(remindTimes, 60 * 60 * 1000).unref()
  let counting = false
  const tellReach = () => {
    if (counting) return
    counting = true
    withClient(async (client) => {
      await tellAzanReach(client)
      await tellFridayWeek(client)
    })
      .catch((err) => console.warn('Mosque reach check failed:', err instanceof Error ? err.message : err))
      .finally(() => {
        counting = false
      })
  }
  tellReach()
  setInterval(tellReach, 2 * 60 * 1000).unref()
  const clearAnnouncements = () =>
    withClient(pruneAnnouncements).catch((err) => console.warn('Announcement clean-up failed:', err instanceof Error ? err.message : err))
  void clearAnnouncements()
  setInterval(clearAnnouncements, 60 * 60 * 1000).unref()
  // Help needs with a later start time: tell followers when it comes.
  let announcing = false
  const announceNeeds = () => {
    if (announcing) return
    announcing = true
    withClient(announceStartedNeeds)
      .catch((err) => console.warn('Need start check failed:', err instanceof Error ? err.message : err))
      .finally(() => {
        announcing = false
      })
  }
  announceNeeds()
  setInterval(announceNeeds, 20 * 1000).unref()
  // Warm Tier-1 city calendars in the background so the first phone open is already correct.
  if (!isMemoryDatabase()) {
    import('./services/ensureCityPrayer.js')
      .then(({ ensureAllCatalogCityYears }) => ensureAllCatalogCityYears())
      .then((results) => {
        const filled = results.filter((r) => r.upserted > 0).length
        if (filled) console.log(`Prayer calendars: filled ${filled} city/year sets`)
      })
      .catch((err) => console.warn('Prayer calendar warm-up failed:', err instanceof Error ? err.message : err))
  }
})

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the other process or change PORT in server/.env`)
    process.exit(1)
  }
  if (err.code === 'EACCES') {
    console.error(
      `Port ${port} is blocked (EACCES). Windows may reserve this port — try PORT=5000 or 8080 in server/.env`,
    )
    process.exit(1)
  }
  throw err
})