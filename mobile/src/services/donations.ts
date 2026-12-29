import { getApiBaseUrl } from '@/src/config/api'
import { apiRequest } from '@/src/services/api'

export type DonationStatus = 'pending' | 'received' | 'not_found'

/** What donors see. Only details the app owner approved. */
export type PublicDonationDetails = {
  payeeName: string
  phone: string
  upiId: string
  qrPath: string | null
  /** Missing from servers without account checks. */
  checked?: boolean
  /** The name the bank has, once PrayNow checked it. */
  bankName?: string
}

export type DonationDetails = {
  id: string
  payeeName: string
  phone: string
  upiId: string
  /** The QR picture as a data URL. */
  qr: string | null
  createdAt: string
  hasProof: boolean
  confirmed: boolean
  confirmedName: string
  checked: boolean
  paused: boolean
}

/** Another admin of the mosque, who can confirm the account. */
export type DonationConfirmer = { id: string; name: string; role: string }

/** `live` is what donors see now, `waiting` is with the app owner, `rejected` was sent back. */
export type ManagerDonationDetails = {
  live: DonationDetails | null
  waiting: (DonationDetails & { senderName: string; confirmerName: string; canConfirm: boolean }) | null
  rejected: DonationDetails | null
  others: DonationConfirmer[]
  /** Sent to admins without Donations, who do not see the account itself. */
  setup?: 'live' | 'waiting' | 'none'
}

export type Donation = {
  id: string
  mosqueId: string
  mosqueName: string
  city: string
  needTitle: string
  donorName: string
  anonymous: boolean
  /** True for the app owner, who never sees who gave. */
  donorHidden: boolean
  /** Whole rupees. */
  amount: number
  reference: string
  status: DonationStatus
  hasScreenshot: boolean
  receiptNo: string
  receiptSentAt: string | null
  createdAt: string
}

export type MosqueDonations = {
  donations: Donation[]
  received: number
  receivedCount: number
  pendingCount: number
}

export type DonationDetailsReview = DonationDetails & {
  mosqueId: string
  mosqueName: string
  city: string
  mosquePhone: string
  senderName: string
  senderMobile: string
  confirmerName: string
  confirmerMobile: string
  live: DonationDetails | null
}

/** An account donors can use now. */
export type LiveDonationAccount = {
  id: string
  mosqueId: string
  mosqueName: string
  city: string
  payeeName: string
  phone: string
  upiId: string
  bankName: string
  /** The second admin, or who the app owner called. */
  confirmedBy: string
  checked: boolean
  paused: boolean
  reports: number
}

export type MosqueDonationTotals = {
  mosqueId: string
  mosqueName: string
  city: string
  received: number
  receivedCount: number
  pendingCount: number
  notFoundCount: number
}

type Report = { amount: number; reference: string; screenshot?: string }

export const qrUrl = (path: string, download = false) => `${getApiBaseUrl()}${path}${download ? '?download=1' : ''}`

// --- Donors ---

export async function fetchDonationDetails(mosqueId: string): Promise<PublicDonationDetails | null> {
  const res = await apiRequest<{ details: PublicDonationDetails | null }>('GET', `/mosques/${mosqueId}/donation-details`)
  return res.details
}

export async function reportDonation(mosqueId: string, body: Report & { needId: string; anonymous: boolean }): Promise<Donation> {
  return (await apiRequest<{ donation: Donation }>('POST', `/mosques/${mosqueId}/donations`, body)).donation
}

export async function resendDonation(donationId: string, body: Report): Promise<Donation> {
  return (await apiRequest<{ donation: Donation }>('PUT', `/me/donations/${donationId}`, body)).donation
}

export async function fetchMyDonations(): Promise<Donation[]> {
  return (await apiRequest<{ donations: Donation[] }>('GET', '/me/donations')).donations
}

export const reportDonationAccount = (mosqueId: string) =>
  apiRequest<{ ok: true }>('POST', `/mosques/${mosqueId}/donation-details/report`, {})

// --- Mosque admins ---

export const fetchManagerDonationDetails = (mosqueId: string) =>
  apiRequest<ManagerDonationDetails>('GET', `/manager/mosques/${mosqueId}/donation-details`)

export const saveDonationDetails = (
  mosqueId: string,
  body: { payeeName: string; upiId: string; qr?: string; keepQr: boolean; proof?: string; keepProof: boolean; confirmerId?: string },
) => apiRequest<ManagerDonationDetails>('PUT', `/manager/mosques/${mosqueId}/donation-details`, body)

export const confirmDonationDetails = (mosqueId: string, detailsId: string, agree: boolean) =>
  apiRequest<ManagerDonationDetails>('POST', `/manager/mosques/${mosqueId}/donation-details/${detailsId}/confirm`, { agree })

export const removeDonationDetails = (mosqueId: string) =>
  apiRequest<ManagerDonationDetails>('DELETE', `/manager/mosques/${mosqueId}/donation-details`)

export const fetchMosqueDonations = (mosqueId: string) =>
  apiRequest<MosqueDonations>('GET', `/manager/mosques/${mosqueId}/donations`)

export async function fetchDonationScreenshot(mosqueId: string, donationId: string): Promise<string> {
  return (await apiRequest<{ image: string }>('GET', `/manager/mosques/${mosqueId}/donations/${donationId}/screenshot`)).image
}

export async function decideDonation(
  mosqueId: string,
  donationId: string,
  action: 'received' | 'not-found' | 'receipt',
  sendReceipt = false,
): Promise<Donation> {
  const path = `/manager/mosques/${mosqueId}/donations/${donationId}/${action}`
  return (await apiRequest<{ donation: Donation }>('POST', path, { sendReceipt })).donation
}

// --- App owner ---

export const fetchDonationOverview = () =>
  apiRequest<{ review: DonationDetailsReview[]; accounts: LiveDonationAccount[]; totals: MosqueDonationTotals[] }>('GET', '/admin/donations')

export type AccountChecks = { proofChecked: boolean; bankName: string; callNote: string }

/** Approving needs the checks. The rest act on an account donors can already see. */
export const reviewDonationDetails = (
  detailsId: string,
  decision: 'approve' | 'reject' | 'pause' | 'resume' | 'clear' | 'ask',
  checks?: AccountChecks,
) => apiRequest<{ ok: true }>('POST', `/admin/donation-details/${detailsId}/${decision}`, checks ?? {})

export async function fetchBankProof(detailsId: string): Promise<string> {
  return (await apiRequest<{ image: string }>('GET', `/admin/donation-details/${detailsId}/proof`)).image
}
