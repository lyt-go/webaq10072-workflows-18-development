import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

/**
 * 标牌核样单：从一条已确认、适用于文本节点的转义规则开出。
 * 核样单锁定开单时的规则快照，之后规则被撤回也不会改变印件与回执上的依据。
 */
export const PROOF_STORAGE_KEY = 'inject-filter-desk:proofs:v1'
export const DEFAULT_PROOF_SAMPLE = '北库 A&B'

export type ProofStatus = '待核样' | '已核样' | '已撤回'

export interface RuleSnapshot {
  module: 'escape'
  row: number
  title: string
  sequence: string
  category: string
  context: string
  doc: string
  editor: string
  date: string
  remark: string
  status: string
}

export interface ProofRecord {
  id: string
  serial: number
  sample: string
  original: string
  glyph: string
  rule: RuleSnapshot
  status: ProofStatus
  createdAt: string
  printedAt?: string
  confirmedAt?: string
  withdrawnAt?: string
}

type ProofLedger = { version: 1; proofs: ProofRecord[] }

const now = () => new Date().toISOString()

function emptyLedger(): ProofLedger {
  return { version: 1, proofs: [] }
}

function readLedger(): ProofLedger {
  const raw = localStorage.getItem(PROOF_STORAGE_KEY)
  if (!raw) return emptyLedger()
  try {
    const parsed = JSON.parse(raw) as Partial<ProofLedger>
    if (parsed.version !== 1 || !Array.isArray(parsed.proofs)) throw new Error('核样台账格式无法读取')
    return { version: 1, proofs: parsed.proofs }
  } catch (cause) {
    throw cause instanceof Error ? cause : new Error('核样台账格式无法读取')
  }
}

function update<T>(operation: (ledger: ProofLedger) => T): T {
  const ledger = readLedger()
  const result = operation(ledger)
  localStorage.setItem(PROOF_STORAGE_KEY, JSON.stringify(ledger))
  return result
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
}

/** 由转义序列推导实际字形；只用于展示，绝不把样文当作 HTML 解析。 */
export function glyphOf(sequence: string): string {
  const text = sequence.trim()
  const hex = /^&#x([0-9a-f]+);$/i.exec(text)
  if (hex) {
    const code = Number.parseInt(hex[1], 16)
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '—'
  }
  const decimal = /^&#([0-9]+);$/.exec(text)
  if (decimal) {
    const code = Number.parseInt(decimal[1], 10)
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '—'
  }
  const named = /^&([A-Za-z][A-Za-z0-9]*);$/.exec(text)
  if (named) return NAMED_ENTITIES[named[1].toLowerCase()] ?? '—'
  return text.length === 1 ? text : '—'
}

export function listProofs(): ProofRecord[] {
  return readLedger().proofs.slice().sort((left, right) => right.serial - left.serial)
}

export function getProof(id: string): ProofRecord | undefined {
  return readLedger().proofs.find((proof) => proof.id === id)
}

export function escapeRowAt(row: number): EntryRow | undefined {
  return listRows('escape').find((item) => Number(item.id) === row)
}

/** 可开核样单的记录：仍已确认，且明确适用于文本节点。撤回的记录不会出现在这里。 */
export function eligibleEscapeRecords(): EntryRow[] {
  return listRows('escape').filter((row) =>
    String(row.status) === '已确认' && String(row['适用上下文'] ?? '') === '文本节点',
  )
}

export function currentRuleStatus(proof: ProofRecord): string {
  return ruleStatusFor(proof.rule.row)
}

export function ruleStatusFor(row: number): string {
  return String(escapeRowAt(row)?.status ?? '已删除')
}

export interface CreateProofInput {
  escapeRow: number
  sample?: string
}

export function createProof(input: CreateProofInput): ProofRecord {
  const row = escapeRowAt(Number(input.escapeRow))
  if (!row) throw new Error('没有找到所选的转义规则')
  if (String(row.status) !== '已确认') throw new Error('所选转义规则未确认或已撤回，不能开核样单')
  if (String(row['适用上下文'] ?? '') !== '文本节点') throw new Error('所选转义规则不适用于文本节点，不能开核样单')
  const sequence = String(row['转义序列'] ?? '').trim()
  if (!sequence) throw new Error('所选转义规则没有转义序列')
  const sample = (input.sample ?? DEFAULT_PROOF_SAMPLE).trim()
  if (!sample || sample.length > 200) throw new Error('标牌正文须为 1 至 200 字符')

  return update((ledger) => {
    const serial = Math.max(0, ...ledger.proofs.map((proof) => proof.serial)) + 1
    const proof: ProofRecord = {
      id: `核样-${String(serial).padStart(3, '0')}`,
      serial,
      sample,
      original: sequence,
      glyph: glyphOf(sequence),
      rule: {
        module: 'escape',
        row: Number(row.id),
        title: `转义规则 · ${sequence}`,
        sequence,
        category: String(row['字符类别'] ?? ''),
        context: String(row['适用上下文'] ?? ''),
        doc: String(row['稿件标识'] ?? ''),
        editor: String(row['经手编辑'] ?? ''),
        date: String(row['登记日期'] ?? ''),
        remark: String(row['备注'] ?? ''),
        status: String(row.status ?? ''),
      },
      status: '待核样',
      createdAt: now(),
    }
    ledger.proofs.push(proof)
    return proof
  })
}

/** 浏览器实际进入打印预览（点击打印或 beforeprint）时记录时间。 */
export function markProofPrinted(id: string): ProofRecord | undefined {
  return update((ledger) => {
    const proof = ledger.proofs.find((item) => item.id === id)
    if (!proof) throw new Error('没有找到此核样单')
    if (proof.status === '已撤回') throw new Error('已撤回的核样单不能打印')
    if (!proof.printedAt) proof.printedAt = now()
    return proof
  })
}

export function confirmProof(id: string): ProofRecord {
  return update((ledger) => {
    const proof = ledger.proofs.find((item) => item.id === id)
    if (!proof) throw new Error('没有找到此核样单')
    if (proof.status === '已撤回') throw new Error('已撤回的核样单不能确认')
    if (proof.status === '已核样') return proof
    if (!proof.printedAt) throw new Error('请先在浏览器打印预览核对核样内容')
    proof.status = '已核样'
    proof.confirmedAt = now()
    return proof
  })
}

export function withdrawProof(id: string): ProofRecord {
  return update((ledger) => {
    const proof = ledger.proofs.find((item) => item.id === id)
    if (!proof) throw new Error('没有找到此核样单')
    if (proof.status === '已撤回') throw new Error('此核样单已经撤回')
    proof.status = '已撤回'
    proof.withdrawnAt = now()
    return proof
  })
}
