import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import {
  changeAccount,
  confirmDetails,
  decideDonation,
  detailsProof,
  detailsToReview,
  donationScreenshot,
  donationTotals,
  donationsOfMosque,
  donationsOfUser,
  liveAccounts,
  managerDetails,
  publicDetails,
  publicQr,
  removeDetails,
  reportAccount,
  reportDonation,
  resendDonation,
  reviewDetails,
  submitDetails,
} from '../services/mosqueDonations.js'

const router = Router()
const pool = getPool()
const isUuid = (value) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(value || ''))
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const owner = [authMiddleware, requireRole('admin')]
const notFound = (error) => ({ error, status: 404 })

/** Runs `fn` with a database client and sends what it returns; `{ error, status }` becomes an error reply. */
const handle = (label, fn) => async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const result = await fn(client, req, res)
    if (res.headersSent) return
    if (result?.error) return res.status(result.status || 400).json({ error: result.error })
    res.json(result)
  } catch (err) {
    console.error(`${label} failed`, err)
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' })
  } finally {
    client.release()
  }
}

const forMosque = (label, fn) =>
  handle(label, async (client, req) => {
    const dbId = await resolveMosqueDbId(client, req.params.id)
    return dbId ? fn(client, dbId, req) : notFound('Mosque not found')
  })

/** The same, only for this mosque's admins who may use Donations. */
const forManaged = (label, fn, need = 'donations') =>
  forMosque(label, async (client, dbId, req) => {
    const error = await denied(client, req.user, dbId, need)
    return error ? { error, status: 403 } : fn(client, dbId, req)
  })
/** Any admin of the mosque: the one asked to confirm an account may not have Donations. */
const ANY_ADMIN = []

// --- Donors ---

router.get(
  '/mosques/:id/donation-details',
  forMosque('Donation details', async (client, dbId) => ({ details: await publicDetails(client, dbId) })),
)

router.get(
  '/donation-qr/:qrId',
  handle('Donation QR', async (client, req, res) => {
    const qr = isUuid(req.params.qrId) ? await publicQr(client, req.params.qrId) : null
    if (!qr) return notFound('QR code not found')
    res.setHeader('Content-Type', qr.type || 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=300')
    if (req.query.download) res.setHeader('Content-Disposition', 'attachment; filename="mosque-donation-qr.jpg"')
    res.send(qr.data)
  }),
)

router.post(
  '/mosques/:id/donations',
  authMiddleware,
  forMosque('Donation report', (client, dbId, req) => reportDonation(client, dbId, req.user.sub, req.body)),
)

router.post(
  '/mosques/:id/donation-details/report',
  authMiddleware,
  forMosque('Donation account report', (client, dbId, req) => reportAccount(client, dbId, req.user.sub)),
)

router.get(
  '/me/donations',
  authMiddleware,
  handle('My donations', async (client, req) => ({ donations: await donationsOfUser(client, req.user.sub) })),
)

router.put(
  '/me/donations/:donationId',
  authMiddleware,
  handle('Donation resend', async (client, req) =>
    isUuid(req.params.donationId)
      ? resendDonation(client, req.params.donationId, req.user.sub, req.body)
      : notFound('Donation not found'),
  ),
)

// --- Mosque admins ---

router.get('/manager/mosques/:id/donation-details', ...manager, forManaged('Donation details', (client, dbId, req) => managerDetails(client, dbId, req.user.sub), ANY_ADMIN))

router.put(
  '/manager/mosques/:id/donation-details',
  ...manager,
  forManaged('Donation details save', async (client, dbId, req) => {
    const result = await submitDetails(client, dbId, req.user.sub, req.body)
    return result.error ? result : managerDetails(client, dbId, req.user.sub)
  }),
)

router.post(
  '/manager/mosques/:id/donation-details/:detailsId/confirm',
  ...manager,
  forManaged('Donation details confirm', async (client, dbId, req) => {
    if (!isUuid(req.params.detailsId) || typeof req.body?.agree !== 'boolean') return notFound('Not found')
    const result = await confirmDetails(client, dbId, { id: req.user.sub }, { detailsId: req.params.detailsId, agree: req.body.agree })
    return result.error ? result : managerDetails(client, dbId, req.user.sub)
  }, ANY_ADMIN),
)

router.delete(
  '/manager/mosques/:id/donation-details',
  ...manager,
  forManaged('Donation details remove', async (client, dbId, req) => {
    await removeDetails(client, dbId)
    return managerDetails(client, dbId, req.user.sub)
  }),
)

/** The app owner can help a mosque that has no admin, but never sees who gave. */
const hideDonor = (req) => req.user.role === 'admin'

router.get(
  '/manager/mosques/:id/donations',
  ...manager,
  forManaged('Donations list', (client, dbId, req) => donationsOfMosque(client, dbId, { hideDonor: hideDonor(req) })),
)

router.get(
  '/manager/mosques/:id/donations/:donationId/screenshot',
  ...manager,
  forManaged('Donation screenshot', async (client, dbId, req) => {
    const allowed = isUuid(req.params.donationId) && !hideDonor(req)
    const image = allowed ? await donationScreenshot(client, dbId, req.params.donationId) : null
    return image ? { image } : notFound('Screenshot not found')
  }),
)

router.post(
  '/manager/mosques/:id/donations/:donationId/:action',
  ...manager,
  forManaged('Donation decision', (client, dbId, req) => {
    const { donationId, action } = req.params
    if (!isUuid(donationId) || !['received', 'not-found', 'receipt'].includes(action)) return notFound('Donation not found')
    return decideDonation(client, dbId, donationId, action, {
      userId: req.user.sub,
      sendReceipt: req.body?.sendReceipt === true,
      hideDonor: hideDonor(req),
    })
  }),
)

// --- App owner ---

router.get(
  '/admin/donations',
  ...owner,
  handle('Donation overview', async (client) => ({
    review: await detailsToReview(client),
    accounts: await liveAccounts(client),
    totals: await donationTotals(client),
  })),
)

router.get(
  '/admin/donation-details/:detailsId/proof',
  ...owner,
  handle('Bank proof', async (client, req, res) => {
    const image = isUuid(req.params.detailsId) ? await detailsProof(client, req.params.detailsId) : null
    res.setHeader('Cache-Control', 'no-store')
    return image ? { image } : notFound('There is no bank proof')
  }),
)

router.post(
  '/admin/donation-details/:detailsId/:decision',
  ...owner,
  handle('Donation details review', async (client, req) => {
    const { detailsId, decision } = req.params
    if (!isUuid(detailsId)) return notFound('Not found')
    if (['pause', 'resume', 'clear', 'ask'].includes(decision)) return changeAccount(client, detailsId, decision)
    if (!['approve', 'reject'].includes(decision)) return notFound('Not found')
    return reviewDetails(client, detailsId, decision === 'approve', req.user.sub, req.body)
  }),
)

export default router
