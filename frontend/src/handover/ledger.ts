import { listRows } from '@/data/local-store'
import { MODULE_BY_KEY } from '@/data/modules'
import { escapeRowAt, getProof, type ProofRecord, type RuleSnapshot } from '@/proofs/proofs'

export const materialKinds = ['简报正文', '离线摘录', '发布清单'] as const
export const receivingDesks = ['早班', '晚班', '发布值守'] as const
export type MaterialKind = typeof materialKinds[number]
export type Desk = typeof receivingDesks[number]

type Source = { module: string; row: number; title: string; state: string }
type Material = { id: string; title: string; kind: MaterialKind; revisions: Revision[] }
type Revision = { number: number; body: string; createdAt: string; state: '草稿' | '已核发' | '已撤回'; source?: Source; proofId?: string }

/** 领取时随材料正文一起实际带走的核样凭据；之后核样单变化不影响这份快照。 */
export type ProofSlip = {
  id: string
  serial: number
  sample: string
  glyph: string
  rule: RuleSnapshot
  registeredAt: string
  printedAt?: string
  confirmedAt: string
  withdrawnAt?: string
  status: '已核样' | '已撤回'
}

type Handover = { id: string; materialId: string; revision: number; desk: Desk; state: '待领取' | '已领取' | '待重核' | '已办结' | '已退回'; createdAt: string; receipt?: Receipt }
type Receipt = {
  materialTitle: string
  body: string
  kind: MaterialKind
  revision: number
  source?: Source
  /** 实际领取到的有效核样；手填交班说明没有这一项。 */
  proof?: ProofSlip
  receivedAt: string
  resolution?: string
  /** 办结后登记的采用依据，回执据此核对用了哪张核样、哪条记录。 */
  adoption?: { proofId: string; ruleRow: number; ruleSequence: string; at: string }
}
type Event = { id: string; at: string; action: string; target: string; desk?: Desk }
export type ReceiptCheck = { id: string; title: string; revision: number; result: '相符' | '有出入'; note: string; checkedAt: string }
type Ledger = { version: 1; materials: Material[]; handovers: Handover[]; events: Event[]; checks: ReceiptCheck[] }

const storageKey = 'inject-filter-desk:handover:v1'
const now = () => new Date().toISOString()
const id = () => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function readLedger(): Ledger {
  const data = localStorage.getItem(storageKey)
  if (!data) return { version: 1, materials: [], handovers: [], events: [], checks: [] }
  const loaded = JSON.parse(data) as Partial<Ledger>
  if (loaded.version !== 1 || !Array.isArray(loaded.materials) || !Array.isArray(loaded.handovers) || !Array.isArray(loaded.events)) {
    throw new Error('交接台账格式无法读取')
  }
  return { version: 1, materials: loaded.materials, handovers: loaded.handovers, events: loaded.events,
    checks: Array.isArray(loaded.checks) ? loaded.checks : [] }
}

function update<T>(operation: (ledger: Ledger) => T): T {
  const ledger = readLedger()
  const result = operation(ledger)
  localStorage.setItem(storageKey, JSON.stringify(ledger))
  return result
}

function append(ledger: Ledger, action: string, target: string, desk?: Desk) {
  ledger.events.push({ id: id(), at: now(), action, target, desk })
}

function materialAt(ledger: Ledger, key: string) {
  const item = ledger.materials.find(r => r.id === key)
  if (!item) throw new Error('没有找到此材料')
  return item
}

function revisionAt(item: Material, number: number) {
  const revision = item.revisions.find(r => r.number === number)
  if (!revision) throw new Error('没有找到此材料版本')
  return revision
}

function handoverAt(ledger: Ledger, key: string) {
  const item = ledger.handovers.find(r => r.id === key)
  if (!item) throw new Error('没有找到此交接')
  return item
}

export function listSourceRecords() {
  return ['filter', 'whitelist', 'sanitize', 'escape', 'batch'].flatMap(module => {
    const info = MODULE_BY_KEY.get(module)
    return info ? listRows(module).map(row => ({ module, row: row.id, title: `${info.name} · ${row[info.fields[0]]}`, state: row.status })) : []
  })
}

function makeRevision(number: number, body: string, source?: Source, proofId?: string): Revision {
  const text = body.trim()
  if (!text || text.length > 60000) throw new Error('正文须为 1 至 60000 字符')
  return { number, body: text, createdAt: now(), state: '草稿', source, proofId }
}

/** 证明当前版本是否实收有效核样：核样单必须已核样未撤回，且所依据的规则仍已确认。 */
export function revisionProofIssue(revision: Revision): string | null {
  if (!revision.proofId) return '此版本未关联核样，只能作为普通交班说明领取，不能办结印刷采用'
  const proof = getProof(revision.proofId)
  if (!proof) return '所关联的核样单不存在'
  if (proof.status === '已撤回') return '所关联的核样单已撤回'
  if (proof.status !== '已核样') return '所关联的核样单尚未完成打印预览核对'
  if (currentRuleStatusOf(proof) !== '已确认') return '核样所依据的转义规则已撤回或未确认'
  return null
}

function currentRuleStatusOf(proof: ProofRecord): string {
  return String(escapeRowAt(proof.rule.row)?.status ?? '已删除')
}

function proofSlipFor(revision: Revision): ProofSlip | undefined {
  // 领取时以核样单的实际状态为准：只有已核样且规则仍已确认的核样才随材料一起带走。
  if (!revision.proofId) return undefined
  const proof = getProof(revision.proofId)
  if (!proof || proof.status !== '已核样' || currentRuleStatusOf(proof) !== '已确认') return undefined
  return {
    id: proof.id, serial: proof.serial, sample: proof.sample, glyph: proof.glyph, rule: { ...proof.rule },
    registeredAt: proof.createdAt, printedAt: proof.printedAt, confirmedAt: proof.confirmedAt ?? now(),
    withdrawnAt: proof.withdrawnAt, status: '已核样',
  }
}

export function registerMaterial(title: string, kind: MaterialKind, body: string, source?: Source, proofId?: string) {
  const label = title.trim()
  if (!label || label.length > 80) throw new Error('标题须为 1 至 80 字符')
  if (!materialKinds.includes(kind)) throw new Error('材料类别无效')
  return update(ledger => {
    const item = { id: id(), title: label, kind, revisions: [makeRevision(1, body, source, proofId)] }
    ledger.materials.push(item)
    append(ledger, '登记材料', item.id)
    return item.id
  })
}

export function reviseMaterial(key: string, body: string, source?: Source, proofId?: string) {
  return update(ledger => {
    const item = materialAt(ledger, key)
    const number = item.revisions[item.revisions.length - 1].number + 1
    item.revisions.push(makeRevision(number, body, source, proofId))
    append(ledger, '登记修订', item.id)
  })
}

export function changeRelease(key: string, number: number, next: '已核发' | '已撤回') {
  return update(ledger => {
    const revision = revisionAt(materialAt(ledger, key), number)
    if (next === '已核发' && revision.state !== '草稿') throw new Error('只能核发草稿版本')
    if (next === '已撤回' && revision.state !== '已核发') throw new Error('只能撤回已核发版本')
    revision.state = next
    append(ledger, next === '已核发' ? '核发材料' : '撤回核发', key)
  })
}

export function dispatchMaterial(key: string, number: number, desk: Desk) {
  if (!receivingDesks.includes(desk)) throw new Error('接班席无效')
  return update(ledger => {
    const item = materialAt(ledger, key)
    const revision = revisionAt(item, number)
    if (revision.state !== '已核发') throw new Error('该版本当前未核发')
    if (ledger.handovers.some(r => r.materialId === key && r.revision === number && r.desk === desk && (r.state === '待领取' || r.state === '已领取'))) {
      throw new Error('同一版本已送交该席位，请等待实际领取或先办理')
    }
    const transfer: Handover = { id: id(), materialId: key, revision: number, desk, state: '待领取', createdAt: now() }
    ledger.handovers.push(transfer)
    append(ledger, '送交接班席', transfer.id, desk)
    return transfer.id
  })
}

export function receiveHandover(key: string) {
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '待领取') throw new Error('此交接已经受理')
    const material = materialAt(ledger, handover.materialId)
    const revision = revisionAt(material, handover.revision)
    if (revision.state !== '已核发') throw new Error('材料已失去领取资格')
    const proof = revision.proofId ? getProof(revision.proofId) : undefined
    if (revision.proofId && !proof) throw new Error('所关联的核样单不存在，不能按印刷核样领取')
    if (proof && proof.status !== '已核样') throw new Error(`所关联的核样单当前为「${proof.status}」，请先发放重核后的新核样`)
    if (proof && currentRuleStatusOf(proof) !== '已确认') {
      throw new Error('核样所依据的转义规则已撤回或未确认，请先发放重核后的新核样')
    }
    handover.receipt = {
      materialTitle: material.title, body: revision.body, revision: revision.number,
      kind: material.kind, source: revision.source, proof: proofSlipFor(revision), receivedAt: now(),
    }
    handover.state = '已领取'
    append(ledger, '领取材料', key, handover.desk)
    if (handover.receipt.proof) append(ledger, '实际收到核样', handover.receipt.proof.id, handover.desk)
  })
}

export type Resolution = '已办结' | '已退回' | '待重核'

export function resolveHandover(key: string, next: Resolution, explanation: string) {
  const reason = explanation.trim()
  if (!reason || reason.length > 300) throw new Error('办理说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '已领取' || !handover.receipt) throw new Error('只有已领取的交接可以办结或退回')
    if (next === '待重核' && !handover.receipt.proof) throw new Error('没有实收核样，无需等待重核')
    if (next === '已办结') {
      const slip = handover.receipt.proof
      if (!slip) throw new Error('手填交班说明没有可用核样，不能办结印刷采用')
      if (slip.status !== '已核样') throw new Error('实收核样未完成核样，不能办结印刷采用')
      // 实收之后核样单本身被撤回，就不能再凭它放行；需另开重核后重新送交。
      const live = getProof(slip.id)
      if (!live || live.status !== '已核样') throw new Error('实收核样已被撤回，请停在待重核并等待新核样')
      // 采用依据以实际领取到的核样快照为准：领取时已核对过规则状态，
      // 之后规则被撤回也不改变这份实收核样；经办仍可选择退回或停在待重核。
      handover.receipt.adoption = { proofId: slip.id, ruleRow: slip.rule.row, ruleSequence: slip.rule.sequence, at: now() }
    }
    handover.state = next
    handover.receipt.resolution = reason
    append(ledger, next === '已办结' ? '办结印刷采用' : next === '待重核' ? '停在待重核' : '退回交接', key, handover.desk)
  })
}

/** 领取后规则被撤回时，凭实收核样可以停在待重核：退回并保留核样凭据供核对。 */
export function receiptRuleIssue(key: string): string | null {
  const handover = handoverAt(readLedger(), key)
  const slip = handover.receipt?.proof
  if (!slip) return null
  return String(escapeRowAt(slip.rule.row)?.status ?? '已删除') === '已确认' ? null : '核样所依据的转义规则已撤回'
}

export function publicCatalog(ledger: Ledger) {
  return ledger.materials.flatMap(material => material.revisions.filter(r => r.state === '已核发').map(revision => ({
    title: material.title, kind: material.kind, version: revision.number, body: revision.body,
  })))
}

export function internalReceipt(ledger: Ledger, key: string) {
  const handover = handoverAt(ledger, key)
  if (!handover.receipt) throw new Error('尚无领取凭据')
  return { version: 1, ...handover }
}

export function recordReceiptCheck(title: string, revision: number, result: ReceiptCheck['result'], note: string) {
  const explanation = note.trim()
  if (!explanation || explanation.length > 300) throw new Error('核对说明须为 1 至 300 字符')
  return update(ledger => {
    const item = { id: id(), title, revision, result, note: explanation, checkedAt: now() }
    ledger.checks.push(item)
    append(ledger, `回执核对${result}`, item.id)
    return item.id
  })
}
