/** Words found in the name of a mosque's, trust's or committee's bank account, but not in a person's name. */
const INSTITUTION =
  /\b(masjid|masjed|musjid|masajid|mosque|jamia|madrasa\w*|madarsa|eidgah|idgah|dargah|waqf|wakf|trust|committee|comm?ittee|comit?tee|cmte|society|samiti|sansthan|foundation|association|anjuman|intezamia|intizamia|welfare|markaz|centre|center|council|board)\b/i

export const looksLikeInstitution = (name) => INSTITUTION.test(String(name || ''))

const words = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

/** True when the bank's name has every word the mosque typed: "JAMA MASJID TRUST REGD" matches "Jama Masjid Trust". */
export function bankNameMatches(typed, bankName) {
  const bank = new Set(words(bankName))
  const wanted = words(typed)
  return wanted.length > 0 && wanted.every((word) => bank.has(word))
}

/** "name@bank" but not "name@example.com". */
const UPI_ID = /[a-z0-9._-]{2,}@[a-z][a-z0-9]+(?![a-z0-9]|[.-][a-z0-9])/i

/** Returns `{ error }` when a public text carries a payment ID, so money only goes to the checked account. */
export function upiInText(...texts) {
  return texts.some((text) => UPI_ID.test(String(text || '')) || /upi:\/\//i.test(String(text || '')))
    ? { error: 'Please take out the UPI ID. Donations go only to the account in Donation details.' }
    : null
}
