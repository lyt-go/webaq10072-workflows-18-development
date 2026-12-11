<script setup lang="ts">
import { computed, ref } from 'vue'
import { publicCatalog, recordReceiptCheck, type ReceiptCheck } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'
import { escapeRowAt, getProof } from '@/proofs/proofs'
import type { ReceiptDocument } from '@/handover/fileReceipt'

const { ledger, notice, error, run } = useLedger()
const receipt = ref<ReceiptDocument>()
const selection = ref(0)
const note = ref('')
const catalog = computed(() => publicCatalog(ledger.value))
const other = computed(() => catalog.value[selection.value])
const history = computed(() => ledger.value.checks.slice().reverse())
const printProof = computed(() => (receipt.value?.proof ? getProof(receipt.value.proof.id) : undefined))
const currentRule = computed(() => {
  const row = receipt.value?.proof?.rule.row ?? receipt.value?.adoption?.ruleRow
  return row ? escapeRowAt(row) : undefined
})
const basisMatches = computed(() => {
  const adoption = receipt.value?.adoption
  if (!adoption) return null
  return !!receipt.value?.proof && adoption.proofId === receipt.value.proof.id && adoption.ruleRow === receipt.value.proof.rule.row
})
let loadRequest = 0

async function openFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  const current = ++loadRequest
  error.value = ''
  notice.value = ''
  receipt.value = undefined
  if (!file) return
  try {
    const { readReceipt } = await import('@/handover/fileReceipt')
    const next = await readReceipt(file)
    if (current === loadRequest) receipt.value = next
  } catch (cause) {
    if (current === loadRequest) error.value = cause instanceof Error ? cause.message : '回执文件无法打开'
  }
}

function complete(result: ReceiptCheck['result']) {
  const document = receipt.value
  if (!document) return
  if (run(() => recordReceiptCheck(document.materialTitle, document.revision, result, note.value), '核对结果已保存')) note.value = ''
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>回执复核</h2><p class="page-desc">打开已领取或已办结的本地回执，核对采用依据与实际印件是否一致。</p></div></header>
    <label>打开内部回执 <input type="file" accept="application/json,.json" @change="openFile" /></label>
    <section v-if="receipt" class="handover-card" aria-label="回执正文">
      <h3>{{ receipt.materialTitle }} · 第 {{ receipt.revision }} 版</h3>
      <p class="handover-body" data-testid="review-body">{{ receipt.body }}</p>
      <time :datetime="receipt.receivedAt">{{ new Date(receipt.receivedAt).toLocaleString() }}</time>
      <article v-if="receipt.proof" class="proof-slip" data-testid="review-proof">
        <h4>核样 {{ receipt.proof.id }} · {{ receipt.proof.status }}</h4>
        <p>标牌正文：<span class="proof-glyph">{{ receipt.proof.sample }}</span> · 字形「{{ receipt.proof.glyph }}」</p>
        <p>所依据记录：转义规则 #{{ receipt.proof.rule.row }} · {{ receipt.proof.rule.category }} · {{ receipt.proof.rule.sequence }} · {{ receipt.proof.rule.context }} · {{ receipt.proof.rule.doc }}</p>
        <p>核样单当前状态 {{ printProof?.status ?? '已删除' }} · 转义记录当前状态 {{ currentRule?.status ?? '已删除' }}</p>
      </article>
      <article v-if="receipt.adoption" class="proof-slip" data-testid="review-adoption">
        <h4>采用依据</h4>
        <p>核样 {{ receipt.adoption.proofId }} · 转义记录 #{{ receipt.adoption.ruleRow }} · {{ receipt.adoption.ruleSequence }}</p>
        <p data-testid="review-basis-match">{{ basisMatches ? '回执所列核样与印件依据一致' : '回执所列核样与印件依据不一致' }}</p>
        <p v-if="currentRule">该转义记录当前原写法 {{ currentRule['转义序列'] }} · 状态 {{ currentRule.status }}</p>
      </article>
      <p v-else-if="receipt.proof" class="warn-note">收件时随附了核样，但尚未实际登记采用（未办结）。</p>
      <label v-if="catalog.length">选择参照材料 <select v-model.number="selection"><option v-for="(item, index) in catalog" :key="index" :value="index">{{ item.title }} · 第 {{ item.version }} 版</option></select></label>
      <p v-if="other" class="handover-body">{{ other.body }}</p>
      <p v-else>当前没有可对照的已核发材料</p>
      <label>核对说明 <input v-model="note" maxlength="300" /></label>
      <button class="btn primary" @click="complete('相符')">记为相符</button>
      <button class="btn" @click="complete('有出入')">记录出入</button>
    </section>
    <section aria-label="复核历史">
      <h3>复核历史</h3>
      <ul class="handover-list"><li v-for="item in history" :key="item.id">{{ item.title }} · 第 {{ item.revision }} 版 · {{ item.result }} · {{ item.note }}</li></ul>
      <p v-if="!history.length">暂无回执核对结果</p>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
