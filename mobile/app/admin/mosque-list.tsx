import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  checkMosqueSheet,
  downloadMosqueSheet,
  downloadSheetProblems,
  fetchSheetUploads,
  saveMosqueSheet,
  undoSheetUpload,
  type SheetChange,
  type SheetCheck,
  type SheetSaved,
  type SheetUpload,
} from '@/src/services/api'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

const PAGE = 40
const XLSX = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** The server takes 10 MB, and base64 makes a file a third bigger. */
const MAX_FILE_BYTES = 7 * 1024 * 1024

type Busy = 'download' | 'check' | 'save' | 'problems' | 'undo' | null

const plural = (n: number) => `${n} ${n === 1 ? 'mosque' : 'mosques'}`
const rowsText = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** Opens the computer's file window. Never settles when it is closed without choosing. */
function pickFile(): Promise<File> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = XLSX
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) resolve(file)
    }
    input.click()
  })
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('This file could not be read'))
    reader.readAsDataURL(file)
  })
}

export default function MosqueListScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<{ name: string; data: string } | null>(null)
  const [check, setCheck] = useState<SheetCheck | null>(null)
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set())
  const [shown, setShown] = useState(PAGE)
  const [saved, setSaved] = useState<SheetSaved | null>(null)
  const [uploads, setUploads] = useState<SheetUpload[]>([])
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null)

  const loadUploads = useCallback(async () => {
    try {
      setUploads(await fetchSheetUploads())
    } catch {
      // Only the history is missing; the rest of the page still works.
    }
  }, [])

  useEffect(() => {
    if (!isAppAdmin(user)) {
      router.replace('/admin')
      return
    }
    void loadUploads()
  }, [user, router, loadUploads])

  const run = async (kind: Exclude<Busy, null>, work: () => Promise<void>) => {
    setBusy(kind)
    setError('')
    setNote('')
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const startOver = () => {
    setFile(null)
    setCheck(null)
    setSaved(null)
    setError('')
    setNote('')
  }

  const download = () =>
    run('download', async () => {
      const today = new Date()
      const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
      saveFile(await downloadMosqueSheet(), `mosque-list-${day}.xlsx`)
      setNote('Downloaded. Fill in the white cells, save the file, then upload it here.')
    })

  const upload = async () => {
    const picked = await pickFile()
    await run('check', async () => {
      if (picked.size > MAX_FILE_BYTES) throw new Error('This file is too big. It should be under 7 MB.')
      const data = await readBase64(picked)
      const result = await checkMosqueSheet(data)
      setFile({ name: picked.name, data })
      setSkipped(new Set())
      setShown(PAGE)
      setCheck(result)
    })
  }

  const chosen = useMemo(() => (check?.changes ?? []).filter((c) => !skipped.has(c.row)), [check, skipped])
  const hiding = chosen.filter((c) => c.kind === 'closed').length

  const save = () =>
    run('save', async () => {
      if (!file) return
      setSaved(await saveMosqueSheet(file.data, chosen.map(({ row, token }) => ({ row, token }))))
      setCheck(null)
      void loadUploads()
    })

  const downloadProblems = () =>
    run('problems', async () => {
      if (file) saveFile(await downloadSheetProblems(file.data), 'mosque-list-to-fix.xlsx')
    })

  const undo = (id: string) =>
    run('undo', async () => {
      const result = await undoSheetUpload(id)
      setConfirmUndo(null)
      startOver()
      setNote(
        `Undone: ${plural(result.restored)} put back.${result.kept ? ` On ${plural(result.kept)}, details changed after the upload were left as they are.` : ''}`,
      )
      await loadUploads()
    })

  const toggle = (row: number) =>
    setSkipped((prev) => {
      const next = new Set(prev)
      if (!next.delete(row)) next.add(row)
      return next
    })

  const messages = (
    <>
      {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </>
  )

  const button = (label: string, kind: Exclude<Busy, null>, onPress: () => void, style: 'main' | 'soft' = 'main', disabled = false) => (
    <Pressable
      onPress={onPress}
      disabled={busy !== null || disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, style === 'soft' && styles.btnSoft, (disabled || (busy !== null && busy !== kind)) && styles.dim, pressed && styles.pressed]}>
      {busy === kind ? (
        <ActivityIndicator size="small" color={style === 'soft' ? paper.ink : paper.onInk} />
      ) : (
        <Text style={[styles.btnText, style === 'soft' && styles.btnSoftText]}>{label}</Text>
      )}
    </Pressable>
  )

  if (Platform.OS !== 'web') {
    return (
      <View style={[styles.page, styles.content]}>
        <View style={styles.card}>
          <Text style={styles.heading}>Open this on a computer</Text>
          <Text style={styles.body}>The mosque list is an Excel file, so this page works in a browser. Sign in there and open App admin, Mosque list.</Text>
        </View>
      </View>
    )
  }

  // ---------- Finished ----------
  if (saved) {
    const latest = uploads[0]
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <View style={styles.inner}>
          {messages}
          <View style={[styles.card, styles.center]}>
            <Ionicons name={saved.saved ? 'checkmark-circle' : 'alert-circle'} size={44} color={saved.saved ? paper.accent : paper.muted} />
            <Text style={styles.title}>{saved.saved ? `${plural(saved.saved)} saved` : 'Nothing was saved'}</Text>
            <Text style={[styles.body, styles.centerText]}>
              {[saved.changed && `${saved.changed} changed`, saved.new && `${saved.new} new`, saved.closed && `${saved.closed} hidden`].filter(Boolean).join(', ')}
            </Text>
            {saved.outdated ? (
              <Text style={[styles.body, styles.centerText]}>
                {plural(saved.outdated)} changed in the app after you checked, so they were left out. Upload the file again to see them.
              </Text>
            ) : null}
            {saved.problems ? (
              <Text style={[styles.body, styles.centerText]}>{rowsText(saved.problems)} could not be saved. Download them, fix them and upload again.</Text>
            ) : null}
          </View>
          {saved.problems ? button(`Download the ${rowsText(saved.problems)} to fix`, 'problems', () => void downloadProblems(), 'soft') : null}
          {saved.saved && latest && !latest.undoneAt
            ? confirmUndo === latest.id
              ? button('Yes, undo this upload', 'undo', () => void undo(latest.id), 'soft')
              : button('Undo this upload', 'undo', () => setConfirmUndo(latest.id), 'soft')
            : null}
          {button('Done', 'check', startOver)}
        </View>
      </ScrollView>
    )
  }

  // ---------- Check the changes ----------
  if (check && file) {
    const count = (kind: SheetChange['kind']) => check.changes.filter((c) => c.kind === kind).length
    const stats: [string, number][] = [
      ['changed', count('changed')],
      ['new', count('new')],
      ['no change', check.unchanged],
    ]
    if (count('closed')) stats.push(['to hide', count('closed')])
    const allOn = skipped.size === 0
    return (
      <View style={styles.page}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.inner}>
            <Text style={styles.title}>Check the changes</Text>
            <Text style={[styles.body, styles.fileName]} numberOfLines={1}>{file.name}</Text>
            {messages}
            <View style={styles.stats}>
              {stats.map(([label, value]) => (
                <View key={label} style={styles.stat}>
                  <Text style={styles.statValue}>{value}</Text>
                  <Text style={styles.statLabel}>{label}</Text>
                </View>
              ))}
              {check.problems.length ? (
                <View style={[styles.stat, styles.statBad]}>
                  <Text style={[styles.statValue, styles.bad]}>{check.problems.length}</Text>
                  <Text style={[styles.statLabel, styles.bad]}>need fixing</Text>
                </View>
              ) : null}
            </View>

            {!check.hasOriginals ? (
              <View style={styles.card}>
                <Text style={styles.heading}>Look at the old values carefully</Text>
                <Text style={styles.body}>
                  This file was not downloaded from this page, so the app cannot tell which cells you edited. Anything different from the live app is shown as a change.
                </Text>
              </View>
            ) : null}

            {check.problems.length ? (
              <View style={styles.card}>
                <Text style={[styles.heading, styles.bad]}>{rowsText(check.problems.length)} will be left out</Text>
                {check.problems.slice(0, 20).map((p) => (
                  <View key={p.row} style={styles.problem}>
                    <Text style={styles.rowName}>{`Row ${p.row} · ${p.name}`}</Text>
                    {p.messages.map((m) => (
                      <Text key={m} style={[styles.small, styles.bad]}>{m}</Text>
                    ))}
                  </View>
                ))}
                {check.problems.length > 20 ? <Text style={[styles.small, styles.more]}>{`and ${check.problems.length - 20} more`}</Text> : null}
                <View style={styles.gap}>{button('Download these rows to fix', 'problems', () => void downloadProblems(), 'soft')}</View>
              </View>
            ) : null}

            {check.changes.length ? (
              <View style={styles.card}>
                <View style={styles.listHead}>
                  <Text style={[styles.heading, styles.flex]}>{plural(check.changes.length)} to save</Text>
                  <Pressable
                    onPress={() => setSkipped(allOn ? new Set(check.changes.map((c) => c.row)) : new Set())}
                    hitSlop={8}
                    accessibilityRole="button">
                    <Text style={styles.link}>{allOn ? 'Untick all' : 'Tick all'}</Text>
                  </Pressable>
                </View>
                {check.changes.slice(0, shown).map((change) => {
                  const on = !skipped.has(change.row)
                  return (
                    <Pressable
                      key={change.row}
                      onPress={() => toggle(change.row)}
                      accessibilityRole="checkbox"
                      aria-checked={on}
                      style={styles.change}>
                      <View style={[styles.check, on && styles.checkOn]}>
                        {on ? <Ionicons name="checkmark" size={14} color={paper.onInk} /> : null}
                      </View>
                      <View style={[styles.flex, !on && styles.dim]}>
                        <Text style={styles.rowName}>
                          {change.name}
                          <Text style={styles.small}>{`  ${change.city} · row ${change.row}`}</Text>
                        </Text>
                        {change.kind === 'new' ? <Text style={[styles.small, styles.fresh]}>New mosque</Text> : null}
                        {change.kind === 'closed' ? <Text style={[styles.small, styles.bad]}>Will be hidden from the app</Text> : null}
                        {change.fields.map((f) => (
                          <Text key={f.key} style={styles.small}>
                            {`${f.label}: `}
                            {f.old ? <Text style={styles.old}>{f.old}</Text> : null}
                            {f.old ? '  ' : ''}
                            <Text style={styles.fresh}>{f.new}</Text>
                          </Text>
                        ))}
                      </View>
                    </Pressable>
                  )
                })}
                {check.changes.length > shown ? (
                  <Pressable onPress={() => setShown((n) => n + PAGE)} accessibilityRole="button" style={styles.showMore}>
                    <Text style={styles.link}>{`Show more (${check.changes.length - shown} left)`}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.heading}>Nothing to save</Text>
                <Text style={styles.body}>{check.problems.length ? 'Every edited row needs fixing first.' : 'This file has no changes.'}</Text>
              </View>
            )}
          </View>
        </ScrollView>
        <View style={styles.bar}>
          <View style={[styles.inner, styles.barRow]}>
            <View style={styles.flex}>{button('Cancel', 'check', startOver, 'soft')}</View>
            <View style={styles.flexWide}>
              {button(hiding ? `Save ${plural(chosen.length)}, hiding ${hiding}` : `Save ${plural(chosen.length)}`, 'save', () => void save(), 'main', chosen.length === 0)}
            </View>
          </View>
        </View>
      </View>
    )
  }

  // ---------- Start ----------
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.inner}>
        {messages}
        <View style={styles.card}>
          <View style={styles.step}>
            <View style={styles.number}><Text style={styles.numberText}>1</Text></View>
            <Text style={styles.heading}>Download the list</Text>
          </View>
          <Text style={styles.body}>Every mosque in the app, as an Excel file. Blank cells never remove anything.</Text>
          {button('Download Excel', 'download', () => void download(), 'soft')}
        </View>

        <View style={styles.card}>
          <View style={styles.step}>
            <View style={styles.number}><Text style={styles.numberText}>2</Text></View>
            <Text style={styles.heading}>Upload the filled file</Text>
          </View>
          <Text style={styles.body}>Nothing is saved until you have checked the changes.</Text>
          <Pressable
            onPress={() => void upload()}
            disabled={busy !== null}
            accessibilityRole="button"
            style={({ pressed }) => [styles.drop, pressed && styles.pressed]}>
            {busy === 'check' ? <ActivityIndicator color={paper.ink} /> : <Ionicons name="document-attach-outline" size={26} color={paper.ink} />}
            <Text style={styles.dropText}>{busy === 'check' ? 'Checking the file' : 'Choose the Excel file'}</Text>
          </Pressable>
        </View>

        {uploads.length ? (
          <View style={styles.card}>
            <Text style={styles.heading}>Past uploads</Text>
            {uploads.map((u) => (
              <View key={u.id} style={styles.past}>
                <View style={styles.flex}>
                  <Text style={styles.rowName}>{plural(u.changed + u.new + u.closed)}</Text>
                  <Text style={styles.small}>{timeAgo(u.createdAt)}</Text>
                </View>
                {u.undoneAt ? (
                  <Text style={styles.small}>Undone</Text>
                ) : confirmUndo === u.id ? (
                  <View style={styles.confirm}>
                    <Pressable onPress={() => setConfirmUndo(null)} disabled={busy !== null} hitSlop={6} accessibilityRole="button">
                      <Text style={styles.link}>Keep</Text>
                    </Pressable>
                    <Pressable onPress={() => void undo(u.id)} disabled={busy !== null} hitSlop={6} accessibilityRole="button">
                      <Text style={[styles.link, styles.bad]}>{busy === 'undo' ? 'Undoing' : 'Yes, undo'}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable onPress={() => setConfirmUndo(u.id)} disabled={busy !== null} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.link}>Undo</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const danger = dark ? '#FF9A8F' : '#8C1D18'
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
    flex: { flex: 1, minWidth: 0 },
    flexWide: { flex: 2, minWidth: 0 },
    center: { alignItems: 'center', paddingVertical: 28 },
    centerText: { textAlign: 'center' },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 12 },
    step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    number: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    numberText: { ...bold, fontSize: 13, color: paper.onInk },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 23, color: paper.ink, marginTop: 4 },
    heading: { ...bold, fontSize: 16, color: paper.ink },
    body: { ...med, fontSize: 13.5, lineHeight: 20, color: paper.muted, marginTop: 6 },
    fileName: { marginTop: 2, marginBottom: 12 },
    btn: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    btnSoft: { backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 14.5, color: paper.onInk },
    btnSoftText: { color: paper.ink },
    drop: { alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 104, marginTop: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.faint, borderRadius: 16 },
    dropText: { ...bold, fontSize: 14, color: paper.ink },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: danger, marginBottom: 12 },
    note: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginBottom: 12 },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    stat: { flexGrow: 1, flexBasis: 120, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    statBad: { backgroundColor: dark ? '#3A1F1D' : '#FBEAE8', borderColor: dark ? '#5A2E2A' : '#F3CFCB' },
    statValue: { ...bold, fontSize: 22, color: paper.ink },
    statLabel: { ...med, fontSize: 12.5, color: paper.muted },
    bad: { color: danger },
    problem: { paddingTop: 10, marginTop: 10, borderTopWidth: 1, borderTopColor: paper.line },
    more: { marginTop: 10 },
    gap: { marginTop: 2 },
    listHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
    change: { flexDirection: 'row', gap: 12, paddingVertical: 11, borderTopWidth: 1, borderTopColor: paper.line },
    check: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: paper.faint, alignItems: 'center', justifyContent: 'center' },
    checkOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    rowName: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink },
    small: { ...med, fontSize: 12.5, lineHeight: 19, color: paper.muted },
    old: { textDecorationLine: 'line-through' },
    fresh: { ...bold, color: dark ? '#7FD6B4' : '#1F6B57' },
    link: { ...bold, fontSize: 13.5, color: paper.ink },
    showMore: { alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: paper.line },
    past: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, marginTop: 10, borderTopWidth: 1, borderTopColor: paper.line },
    confirm: { flexDirection: 'row', gap: 18 },
    bar: { paddingHorizontal: 16, paddingBottom: 14, borderTopWidth: 1, borderTopColor: paper.line, backgroundColor: paper.card },
    barRow: { flexDirection: 'row', gap: 10 },
    dim: { opacity: 0.45 },
    pressed: { opacity: 0.7 },
  }
})
