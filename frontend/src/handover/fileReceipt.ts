export type ReceiptProof = {
  id: string
  serial: number
  sample: string
  glyph: string
  rule: { module: string; row: number; title: string; sequence: string; category: string; context: string; doc: string; editor: string; date: string; remark: string; status: string }
  status: '已核样' | '已撤回'
  registeredAt: string
  printedAt?: string
  confirmedAt: string
}

export type ReceiptAdoption = { proofId: string; ruleRow: number; ruleSequence: string; at: string }

export type ReceiptDocument = {
  materialTitle: string
  body: string
  revision: number
  receivedAt: string
  proof?: ReceiptProof
  adoption?: ReceiptAdoption
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readProof(value: unknown): ReceiptProof | undefined {
  if (value === undefined) return undefined
  if (!record(value) || !record(value.rule)) throw new Error('回执中的核样凭据格式无效')
  const { id, serial, sample, glyph, rule, status, registeredAt, printedAt, confirmedAt } = value
  if (typeof id !== 'string' || !id.trim()
      || typeof serial !== 'number' || !Number.isSafeInteger(serial) || serial < 1
      || typeof sample !== 'string' || !sample.trim()
      || typeof glyph !== 'string'
      || typeof status !== 'string' || (status !== '已核样' && status !== '已撤回')
      || typeof registeredAt !== 'string' || !Number.isFinite(Date.parse(registeredAt))
      || (printedAt !== undefined && (typeof printedAt !== 'string' || !Number.isFinite(Date.parse(printedAt))))
      || typeof confirmedAt !== 'string' || !Number.isFinite(Date.parse(confirmedAt))
      || rule.module !== 'escape'
      || typeof rule.row !== 'number' || !Number.isSafeInteger(rule.row) || rule.row < 1
      || typeof rule.sequence !== 'string' || !rule.sequence.trim()) {
    throw new Error('回执缺少有效的核样编号、样文、字形或所依据的转义记录')
  }
  return { id, serial, sample, glyph, rule: rule as ReceiptProof['rule'], status, registeredAt, printedAt, confirmedAt }
}

function readAdoption(value: unknown): ReceiptAdoption | undefined {
  if (value === undefined) return undefined
  if (!record(value)
      || typeof value.proofId !== 'string' || !value.proofId.trim()
      || typeof value.ruleRow !== 'number' || !Number.isSafeInteger(value.ruleRow) || value.ruleRow < 1
      || typeof value.ruleSequence !== 'string' || !value.ruleSequence.trim()
      || typeof value.at !== 'string' || !Number.isFinite(Date.parse(value.at))) {
    throw new Error('回执中的采用依据格式无效')
  }
  return { proofId: value.proofId, ruleRow: value.ruleRow, ruleSequence: value.ruleSequence, at: value.at }
}

export async function readReceipt(file: File): Promise<ReceiptDocument> {
  if (file.size > 1024 * 1024) throw new Error('回执文件不能超过 1 MiB')
  let value: unknown
  try { value = JSON.parse(await file.text()) }
  catch { throw new Error('回执文件内容无法读取为 JSON') }
  if (!record(value) || value.version !== 1 || !record(value.receipt)) throw new Error('未识别的回执格式')
  const { materialTitle, body, revision, receivedAt } = value.receipt
  if (typeof materialTitle !== 'string' || !materialTitle.trim() || materialTitle.length > 80
      || typeof body !== 'string' || !body.trim() || body.length > 60000
      || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1
      || typeof receivedAt !== 'string' || !Number.isFinite(Date.parse(receivedAt))) {
    throw new Error('回执缺少有效标题、正文、版本或领取时间')
  }
  return {
    materialTitle, body, revision, receivedAt,
    proof: readProof(value.receipt.proof),
    adoption: readAdoption(value.receipt.adoption),
  }
}
