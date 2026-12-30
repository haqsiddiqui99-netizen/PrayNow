import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { radius } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { adminRoleLabel } from '@/src/utils/adminRoles'
import { isAppAdmin } from '@/src/utils/roles'
import { TOPIC_LABEL } from '@/src/utils/requestTopics'
import { RemoteImage } from '@/src/components/RemoteImage'
import {
  approveMosqueRequest,
  askMosqueRequestDetails,
  fetchAdminMosqueRequests,
  INFO_TOPICS,
  type InfoTopic,
  rejectMosqueRequest,
  resolveApiUrl,
  type MosqueRequest,
  type MosqueRequestStatus,
} from '@/src/services/api'

function timingLine(request: MosqueRequest) {
  const parts: string[] = []
  for (const name of ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']) {
    const slot = request.timings?.[name]
    const bits: string[] = []
    if (name === 'Maghrib' && request.maghribOffsetMinutes != null) bits.push(`sunset +${request.maghribOffsetMinutes}m`)
    else if (slot?.azan) bits.push(slot.azan)
    if (slot?.jamat) bits.push(slot.jamat)
    if (bits.length) parts.push(`${name} ${bits.join(' / ')}`)
  }
  ;(request.jumaSessions ?? []).forEach((j, i, all) => {
    const bits = [j.azan && `azan ${j.azan}`, j.khutba && `khutbah ${j.khutba}`, j.namaz && `namaz ${j.namaz}`].filter(Boolean)
    if (bits.length) parts.push(`Juma${all.length > 1 ? ` ${i + 1}` : ''} ${bits.join(' / ')}`)
  })
  if (request.nightTimings?.sehriEnd) parts.push(`Sehri ${request.nightTimings.sehriEnd}`)
  if (request.nightTimings?.iftar) parts.push(`Iftar ${request.nightTimings.iftar}`)
  return parts.join(' · ')
}

/** Everyone the sender listed, with the key of their role. */
function membersOf(request: MosqueRequest) {
  return [
    ...(request.imams ?? []).map((p) => ({ ...p, role: 'imam' })),
    ...(request.moazzins ?? []).map((p) => ({ ...p, role: 'moazzin' })),
    ...(request.committee ?? []).map((p) => ({ ...p, role: p.role || 'member' })),
  ]
}

/** A request photo's id is the last part of its URL. */
const photoIdOf = (url: string) => url.split('/').pop() ?? url

const FILTERS: { key: MosqueRequestStatus | 'all'; label: TranslationKey }[] = [
  { key: 'pending', label: 'owner.fPending' },
  { key: 'needs_info', label: 'owner.fNeedsInfo' },
  { key: 'approved', label: 'owner.fApproved' },
  { key: 'rejected', label: 'owner.fRejected' },
  { key: 'all', label: 'owner.fAll' },
]

const STATUS_LABEL: Record<MosqueRequestStatus, TranslationKey> = {
  pending: 'addMosque.statusPending',
  needs_info: 'addMosque.statusNeedsInfo',
  approved: 'addMosque.statusApproved',
  rejected: 'addMosque.statusRejected',
}

export default function MosqueRequestsScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { user } = useAuth()
  const { t } = useLanguage()
  const router = useRouter()

  const [filter, setFilter] = useState<MosqueRequestStatus | 'all'>('pending')
  const [requests, setRequests] = useState<MosqueRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [actingOn, setActingOn] = useState('')
  /** Photos left out per request; everything else is kept on approval. */
  const [leftOut, setLeftOut] = useState<Record<string, string[]>>({})
  /** The request whose "Ask for details" panel is open, with what is ticked so far. */
  const [asking, setAsking] = useState<{ id: string; topics: InfoTopic[] } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRequests(await fetchAdminMosqueRequests(filter))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [filter, t])

  useEffect(() => {
    if (!isAppAdmin(user)) {
      router.replace('/admin')
      return
    }
    void load()
  }, [user, router, load])

  const review = async (request: MosqueRequest, action: 'approve' | 'reject') => {
    setActingOn(request.id)
    setError('')
    try {
      const note = notes[request.id]?.trim() ?? ''
      if (action === 'approve') {
        const out = leftOut[request.id] ?? []
        const keep = request.photoUrls.filter((url) => !out.includes(url)).map(photoIdOf)
        const mosque = await approveMosqueRequest(request.id, note, keep)
        showToast(t(mosque.isActive === false ? 'owner.createdHidden' : 'owner.createdBody', { name: mosque.name }))
      } else {
        await rejectMosqueRequest(request.id, note)
      }
      setNotes((prev) => ({ ...prev, [request.id]: '' }))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.reviewFail'))
    } finally {
      setActingOn('')
    }
  }

  const sendAsk = async (request: MosqueRequest) => {
    if (!asking) return
    const note = notes[request.id]?.trim() ?? ''
    if (!asking.topics.length && !note) {
      setError(t('owner.askPick'))
      return
    }
    setActingOn(request.id)
    setError('')
    try {
      await askMosqueRequestDetails(request.id, asking.topics, note)
      showToast(t('owner.askSent', { name: request.ownerName }))
      setAsking(null)
      setNotes((prev) => ({ ...prev, [request.id]: '' }))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.reviewFail'))
    } finally {
      setActingOn('')
    }
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <Text style={styles.lead}>{t('owner.reqLead')}</Text>

      <View style={styles.filterRow}>
        {FILTERS.map((option) => (
          <Pressable
            key={option.key}
            style={[styles.filterChip, filter === option.key && styles.filterChipActive]}
            onPress={() => setFilter(option.key)}>
            <Text
              style={[styles.filterText, filter === option.key && styles.filterTextActive]}>
              {t(option.label)}
            </Text>
          </Pressable>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : requests.length === 0 ? (
        <Text style={styles.empty}>{t('owner.reqEmpty')}</Text>
      ) : (
        requests.map((request) => (
          <View key={request.id} style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.name} numberOfLines={2}>
                {request.name}
              </Text>
              <Text
                style={[
                  styles.statusPill,
                  request.status === 'approved' && styles.statusApproved,
                  request.status === 'rejected' && styles.statusRejected,
                  request.status === 'needs_info' && styles.statusNeedsInfo,
                ]}>
                {STATUS_LABEL[request.status] ? t(STATUS_LABEL[request.status]) : request.status}
              </Text>
            </View>

            <Text style={styles.address}>{request.address}</Text>
            <Text style={styles.meta}>
              {[request.area, request.city].filter(Boolean).join(' · ') || t('owner.noArea')}
              {request.lat != null && request.lng != null
                ? `  ·  ${request.lat.toFixed(4)}, ${request.lng.toFixed(4)}`
                : `  ·  ${t('owner.noCoords')}`}
            </Text>

            {request.photoUrls.length > 0 ? (
              <>
                {request.status === 'pending' || request.status === 'needs_info' ? (
                  <Text style={styles.meta}>
                    {t('owner.photosKept', {
                      count: request.photoUrls.length - (leftOut[request.id]?.length ?? 0),
                      total: request.photoUrls.length,
                    })}
                  </Text>
                ) : null}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photoRow}>
                  {request.photoUrls.map((url) => {
                    const open = request.status === 'pending' || request.status === 'needs_info'
                    const kept = !(leftOut[request.id] ?? []).includes(url)
                    return (
                      <Pressable
                        key={url}
                        disabled={!open}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: kept }}
                        onPress={() =>
                          setLeftOut((prev) => {
                            const list = prev[request.id] ?? []
                            return { ...prev, [request.id]: kept ? [...list, url] : list.filter((x) => x !== url) }
                          })
                        }
                        style={styles.photoWrap}>
                        <RemoteImage uri={resolveApiUrl(url)} style={[styles.photo, open && !kept && styles.photoOut]} />
                        {open ? (
                          <View style={[styles.photoCheck, !kept && styles.photoCheckOff]}>
                            {kept ? <Ionicons name="checkmark" size={13} color="#FFFFFF" /> : null}
                          </View>
                        ) : null}
                      </Pressable>
                    )
                  })}
                </ScrollView>
                {request.status === 'pending' || request.status === 'needs_info' ? (
                  <Text style={styles.meta}>{t('owner.photosKeep')}</Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.meta}>{t('owner.noPhotos')}</Text>
            )}

            <View style={styles.contactBlock}>
              <Text style={styles.contactLabel}>{t('owner.callToConfirm')}</Text>
              <Text style={styles.contactValue}>
                {[
                  request.ownerName,
                  request.contactRole === 'self' ? t('owner.theSender') : adminRoleLabel(request.contactRole, t),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <View style={styles.contactActions}>
                <Pressable
                  style={styles.contactBtn}
                  onPress={() => void Linking.openURL(`tel:${request.ownerMobile}`)}>
                  <Ionicons name="call-outline" size={14} color={colors.primary} />
                  <Text style={styles.contactBtnText}>{request.ownerMobile}</Text>
                </Pressable>
                {request.ownerEmail ? (
                  <Pressable
                    style={styles.contactBtn}
                    onPress={() => void Linking.openURL(`mailto:${request.ownerEmail}`)}>
                    <Ionicons name="mail-outline" size={14} color={colors.primary} />
                    <Text style={styles.contactBtnText}>{request.ownerEmail}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {membersOf(request).length ? (
              <View style={styles.contactBlock}>
                <Text style={styles.contactLabel}>{t('addMosque.sectionPeople')}</Text>
                {membersOf(request).map((person, index) => (
                  <View key={index} style={styles.memberRow}>
                    <Text style={styles.memberName}>{`${person.name} · ${adminRoleLabel(person.role, t)}`}</Text>
                    {person.mobile ? (
                      <Pressable onPress={() => void Linking.openURL(`tel:${person.mobile}`)} hitSlop={6} accessibilityRole="link">
                        <Text style={styles.contactBtnText}>{person.mobile}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            {request.facilities?.length ? (
              <Text style={styles.meta}>{request.facilities.join(', ')}</Text>
            ) : null}
            {timingLine(request) ? <Text style={styles.meta}>{timingLine(request)}</Text> : null}
            {request.notes ? <Text style={styles.notes}>“{request.notes}”</Text> : null}

            <Text style={styles.submitter}>
              {t('owner.sentBy', { name: request.submittedByName || t('owner.unknown') })}
              {request.submittedByMobile ? ` (${request.submittedByMobile})` : ''}
            </Text>

            {request.infoRequest && (request.status === 'needs_info' || request.status === 'pending') ? (
              <View style={styles.askedBox}>
                <Text style={styles.askedText}>
                  {t('owner.askedFor', {
                    list: request.infoRequest.topics.map((topic) => t(TOPIC_LABEL[topic])).join(', ') || t('ask.other'),
                  })}
                </Text>
                {request.infoRequest.note ? <Text style={styles.askedNote}>“{request.infoRequest.note}”</Text> : null}
                {request.status === 'pending' && request.infoRequest.answeredAt ? (
                  <Text style={styles.askedDone}>{t('owner.detailsAdded')}</Text>
                ) : null}
              </View>
            ) : null}

            {request.status === 'pending' || request.status === 'needs_info' ? (
              <>
                {asking?.id === request.id ? (
                  <View style={styles.askPanel}>
                    <Text style={styles.contactLabel}>{t('owner.askWhat')}</Text>
                    {INFO_TOPICS.map((topic) => {
                      const on = asking.topics.includes(topic)
                      return (
                        <Pressable
                          key={topic}
                          style={styles.askRow}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          onPress={() =>
                            setAsking((prev) =>
                              prev && {
                                ...prev,
                                topics: on ? prev.topics.filter((x) => x !== topic) : [...prev.topics, topic],
                              },
                            )
                          }>
                          <View style={[styles.askBox, on && styles.askBoxOn]}>
                            {on ? <Ionicons name="checkmark" size={13} color={colors.surface2} /> : null}
                          </View>
                          <Text style={styles.askLabel}>{t(TOPIC_LABEL[topic])}</Text>
                        </Pressable>
                      )
                    })}
                  </View>
                ) : null}
                <TextInput
                  style={styles.noteInput}
                  value={notes[request.id] ?? ''}
                  onChangeText={(text) => setNotes((prev) => ({ ...prev, [request.id]: text }))}
                  placeholder={asking?.id === request.id ? t('owner.askNotePh') : t('owner.notePh')}
                  multiline={asking?.id === request.id}
                  placeholderTextColor={colors.textMuted}
                />
                {asking?.id === request.id ? (
                  <View style={styles.actions}>
                    <Pressable
                      style={[styles.approveBtn, actingOn === request.id && styles.btnBusy]}
                      disabled={actingOn === request.id}
                      onPress={() => void sendAsk(request)}>
                      <Text style={styles.approveText}>
                        {actingOn === request.id ? t('owner.working') : t('owner.askSend', { name: request.ownerName })}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.rejectBtn} onPress={() => setAsking(null)}>
                      <Text style={styles.cancelText}>{t('addMosque.cancelUpdate')}</Text>
                    </Pressable>
                  </View>
                ) : (
                <View style={styles.actions}>
                  <Pressable
                    style={[styles.approveBtn, actingOn === request.id && styles.btnBusy]}
                    disabled={actingOn === request.id}
                    onPress={() => void review(request, 'approve')}>
                    <Text style={styles.approveText}>
                      {actingOn === request.id
                        ? t('owner.working')
                        : !request.photoUrls.length
                          ? t('owner.approve')
                          : request.photoUrls.length - (leftOut[request.id]?.length ?? 0) > 0
                            ? t('owner.approveKeep', { count: request.photoUrls.length - (leftOut[request.id]?.length ?? 0) })
                            : t('owner.approveNoPhotos')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.rejectBtn, actingOn === request.id && styles.btnBusy]}
                    disabled={actingOn === request.id}
                    onPress={() => void review(request, 'reject')}>
                    <Text style={styles.rejectText}>{t('owner.reject')}</Text>
                  </Pressable>
                </View>
                )}
                {asking?.id === request.id ? null : (
                  <Pressable
                    style={styles.askBtn}
                    disabled={actingOn === request.id}
                    onPress={() => setAsking({ id: request.id, topics: request.infoRequest?.topics ?? [] })}>
                    <Ionicons name="chatbubble-ellipses-outline" size={15} color={colors.textPrimary} />
                    <Text style={styles.askBtnText}>{t('owner.askDetails')}</Text>
                  </Pressable>
                )}
              </>
            ) : request.reviewNote ? (
              <Text style={styles.reviewNote}>{t('owner.reviewNote', { note: request.reviewNote })}</Text>
            ) : null}
          </View>
        ))
      )}
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  lead: {fontSize: 12.5, color: colors.textSecondary, lineHeight: 18, marginBottom: 12 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.pillBorder },
  filterText: {fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  filterTextActive: { color: colors.primary },
  loader: { marginTop: 24 },
  empty: {fontSize: 13, color: colors.textMuted, marginTop: 16 },
  error: {color: colors.accent, fontWeight: '600', fontSize: 12.5, marginBottom: 10 },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: {flex: 1, fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  statusPill: {overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    color: colors.textSecondary,
    backgroundColor: colors.surface1,
  },
  statusApproved: { color: colors.primary, backgroundColor: colors.primarySoft },
  statusRejected: { color: colors.accent, backgroundColor: colors.warningBg },
  statusNeedsInfo: { color: '#70470A', backgroundColor: '#FBEDD3' },
  askedBox: {
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.surface1,
    borderWidth: 1,
    borderColor: colors.border,
  },
  askedText: { fontSize: 12.5, fontWeight: '700', color: colors.textPrimary },
  askedNote: { fontSize: 12, color: colors.textSecondary, marginTop: 4, fontStyle: 'italic' },
  askedDone: { fontSize: 12, fontWeight: '700', color: colors.primary, marginTop: 6 },
  askPanel: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  askBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askBoxOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  askLabel: { fontSize: 13.5, fontWeight: '600', color: colors.textPrimary },
  askBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface1,
  },
  askBtnText: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  cancelText: { color: colors.textSecondary, fontWeight: '800', fontSize: 13 },
  address: {fontSize: 12.5, color: colors.textSecondary, marginTop: 6, lineHeight: 18 },
  meta: {fontSize: 11, color: colors.textMuted, marginTop: 4 },
  photoRow: { marginTop: 10 },
  photoWrap: { marginRight: 8 },
  photo: {
    width: 96,
    height: 96,
    borderRadius: 8,
    backgroundColor: colors.surface1,
  },
  photoOut: { opacity: 0.35 },
  photoCheck: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F1F2E',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  photoCheckOff: { backgroundColor: 'rgba(255,255,255,0.9)', borderColor: '#8C96A3' },
  contactBlock: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  contactLabel: {fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  contactValue: {fontSize: 13.5, fontWeight: '700', color: colors.textPrimary, marginTop: 3 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  memberName: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  contactActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.pillBorder,
  },
  contactBtnText: {fontSize: 12, fontWeight: '700', color: colors.primary },
  notes: {fontSize: 12, color: colors.textSecondary, marginTop: 10, fontStyle: 'italic', lineHeight: 17 },
  submitter: {fontSize: 10.5, color: colors.textMuted, marginTop: 10 },
  noteInput: {borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginTop: 12,
    backgroundColor: colors.surface0,
    color: colors.textPrimary,
    fontSize: 12.5,
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnBusy: { opacity: 0.6 },
  approveBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  approveText: {color: colors.surface2, fontWeight: '800', fontSize: 13 },
  rejectBtn: {
    paddingHorizontal: 18,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface1,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rejectText: {color: colors.accent, fontWeight: '800', fontSize: 13 },
  reviewNote: {fontSize: 11.5, color: colors.textSecondary, marginTop: 10, fontStyle: 'italic' },
}))
