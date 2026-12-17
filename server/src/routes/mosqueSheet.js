import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import {
  SheetError,
  applyMosqueSheet,
  exportMosqueSheet,
  listMosqueSheetUploads,
  previewMosqueSheet,
  problemRowsSheet,
  undoMosqueSheetUpload,
} from '../services/mosqueSheet.js'

const router = Router()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const ownerOnly = [authMiddleware, requireRole('admin')]

/** Runs the work and turns a SheetError into a message the owner can act on. */
const handle = (fallback, work) => async (req, res) => {
  try {
    await withClient((client) => work(client, req, res))
  } catch (err) {
    if (err instanceof SheetError) return res.status(400).json({ error: err.message })
    console.error('mosque sheet failed', err)
    res.status(500).json({ error: fallback })
  }
}

router.get(
  '/admin/mosque-sheet',
  ...ownerOnly,
  handle('Could not make the file', async (client, _req, res) => {
    res.type(XLSX).send(await exportMosqueSheet(client))
  }),
)

router.post(
  '/admin/mosque-sheet/check',
  ...ownerOnly,
  handle('Could not check the file', async (client, req, res) => {
    res.json(await previewMosqueSheet(client, req.body?.file))
  }),
)

router.post(
  '/admin/mosque-sheet/problems',
  ...ownerOnly,
  handle('Could not make the file', async (client, req, res) => {
    res.type(XLSX).send(await problemRowsSheet(client, req.body?.file))
  }),
)

router.post(
  '/admin/mosque-sheet/save',
  ...ownerOnly,
  handle('Could not save the mosques. Nothing was changed.', async (client, req, res) => {
    res.json(await applyMosqueSheet(client, req.user.sub, req.body?.file, req.body?.rows))
  }),
)

router.get(
  '/admin/mosque-sheet/uploads',
  ...ownerOnly,
  handle('Could not load past uploads', async (client, _req, res) => {
    res.json({ uploads: await listMosqueSheetUploads(client) })
  }),
)

router.post(
  '/admin/mosque-sheet/uploads/:id/undo',
  ...ownerOnly,
  handle('Could not undo the upload. Nothing was changed.', async (client, req, res) => {
    if (!UUID_RE.test(req.params.id)) throw new SheetError('Upload not found')
    res.json(await undoMosqueSheetUpload(client, req.params.id))
  }),
)

export default router
