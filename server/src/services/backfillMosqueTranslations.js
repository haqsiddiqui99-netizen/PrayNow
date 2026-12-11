import { localizePlaceName } from '../i18n/placeNames.ts'

/**
 * Fill empty name_hi/ur/ar and address_hi/ur/ar once from localizePlaceName.
 * Never overwrites a non-empty translation.
 */
export async function backfillMosqueTranslations(client) {
  const { rows } = await client.query(
    `SELECT id, name, address,
            name_hi, name_ur, name_ar,
            address_hi, address_ur, address_ar
     FROM mosques
     WHERE name_hi = '' OR name_ur = '' OR name_ar = ''
        OR address_hi = '' OR address_ur = '' OR address_ar = ''`,
  )
  if (!rows.length) return 0

  let updated = 0
  for (const row of rows) {
    const nameHi = row.name_hi || localizePlaceName(row.name, 'hi')
    const nameUr = row.name_ur || localizePlaceName(row.name, 'ur')
    const nameAr = row.name_ar || localizePlaceName(row.name, 'ar')
    const addressHi = row.address_hi || localizePlaceName(row.address, 'hi')
    const addressUr = row.address_ur || localizePlaceName(row.address, 'ur')
    const addressAr = row.address_ar || localizePlaceName(row.address, 'ar')

    const changed =
      nameHi !== (row.name_hi || '') ||
      nameUr !== (row.name_ur || '') ||
      nameAr !== (row.name_ar || '') ||
      addressHi !== (row.address_hi || '') ||
      addressUr !== (row.address_ur || '') ||
      addressAr !== (row.address_ar || '')
    if (!changed) continue

    await client.query(
      `UPDATE mosques SET
         name_hi = CASE WHEN name_hi = '' THEN $2 ELSE name_hi END,
         name_ur = CASE WHEN name_ur = '' THEN $3 ELSE name_ur END,
         name_ar = CASE WHEN name_ar = '' THEN $4 ELSE name_ar END,
         address_hi = CASE WHEN address_hi = '' THEN $5 ELSE address_hi END,
         address_ur = CASE WHEN address_ur = '' THEN $6 ELSE address_ur END,
         address_ar = CASE WHEN address_ar = '' THEN $7 ELSE address_ar END
       WHERE id = $1`,
      [row.id, nameHi, nameUr, nameAr, addressHi, addressUr, addressAr],
    )
    updated += 1
  }
  return updated
}