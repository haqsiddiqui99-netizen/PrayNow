import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { resolveMosqueDbId, userCanManageMosque } from '../services/mosques.js'
import {
  decideDonation,
  detailsToReview,
  donationScreenshot,
  donationTotals,
  donationsOfMosque,
  donationsOfUser,
  managerDetails,
  publicDetails,
  publicQr,
  removeDetails,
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

/** The same, only for people who run this mosque. */
const forManaged = (label, fn) =>
  forMosque(label, async (client, dbId, req) =>
    (await userCanManageMosque(client, req.user.sub, req.user.role, dbId))
      ? fn(client, dbId, req)
      : { error: 'Not assigned to this mosque', status: 403 },
  )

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

router.get('/manager/mosques/:id/donation-details', ...manager, forManaged('Donation details', managerDetails))

router.put(
  '/manager/mosques/:id/donation-details',
  ...manager,
  forManaged('Donation details save', async (client, dbId, req) => {
    const result = await submitDetails(client, dbId, req.user.sub, req.body)
    return result.error ? result : managerDetails(client, dbId)
  }),
)

router.delete(
  '/manager/mosques/:id/donation-details',
  ...manager,
  forManaged('Donation details remove', async (client, dbId) => {
    await removeDetails(client, dbId)
    return managerDetails(client, dbId)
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
    totals: await donationTotals(client),
  })),
)

router.post(
  '/admin/donation-details/:detailsId/:decision',
  ...owner,
  handle('Donation details review', async (client, req) => {
    const { detailsId, decision } = req.params
    if (!isUuid(detailsId) || !['approve', 'reject'].includes(decision)) return notFound('Not found')
    return reviewDetails(client, detailsId, decision === 'approve', req.user.sub)
  }),
)

export default router
