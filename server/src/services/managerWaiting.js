import { listCorrectionsForMosque, correctionPermission } from './mosqueCorrections.js'
import { setupFor } from './mosqueSetup.js'
import { isImam } from './imamQuestions.js'
import { managerNikah } from './nikah.js'
import { managerBoard } from './ramadanBoard.js'

const waitingIn = ({ requests, iftar }) => [...requests, ...(iftar?.offers ?? [])].filter((r) => r.status === 'waiting').length

/** How many things wait for this person's answer, one number for each page of My mosque, and which details are missing. */
export async function managerWaiting(client, dbId, userId, permissions) {
  const board = permissions.includes('board')
  const count = async (sql, values) => (await client.query(sql, values)).rows.length
  const corrections = (await listCorrectionsForMosque(client, dbId)).filter((c) => permissions.includes(correctionPermission(c.topic)))
  // Any admin can be asked to confirm the donation account, also without the donations permission.
  const confirmAccount = await count(
    `SELECT id FROM mosque_donation_details WHERE mosque_id = $1 AND status = 'pending' AND confirmer_id = $2 AND confirmed_at IS NULL`,
    [dbId, userId],
  )
  const donations = permissions.includes('donations')
    ? await count(`SELECT id FROM mosque_donations WHERE mosque_id = $1 AND status = 'pending'`, [dbId])
    : 0
  const boardTimes = permissions.includes('times') ? await count(`SELECT id FROM mosque_time_reports WHERE mosque_id = $1`, [dbId]) : 0
  return {
    details: corrections.length + boardTimes,
    donations: donations + (confirmAccount ? 1 : 0),
    confirmAccount: confirmAccount > 0,
    classes: board
      ? await count(
          `SELECT r.id FROM class_requests r INNER JOIN mosque_classes c ON c.id = r.class_id WHERE c.mosque_id = $1 AND r.status = 'waiting'`,
          [dbId],
        )
      : 0,
    nikah: board ? waitingIn(await managerNikah(client, dbId)) : 0,
    ask: (await isImam(client, dbId, userId)) ? await count(`SELECT id FROM imam_questions WHERE mosque_id = $1 AND status = 'waiting'`, [dbId]) : 0,
    ramadan: board ? waitingIn(await managerBoard(client, dbId)) : 0,
    setup: await setupFor(client, dbId, permissions),
  }
}
