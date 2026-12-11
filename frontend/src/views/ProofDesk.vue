<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  confirmProof, createProof, DEFAULT_PROOF_SAMPLE, eligibleEscapeRecords, listProofs,
  markProofPrinted, withdrawProof, type ProofRecord,
} from '@/proofs/proofs'

const proofs = ref<ProofRecord[]>([])
const escapeRecords = ref(eligibleEscapeRecords())
const ruleRow = ref('')
const sample = ref(DEFAULT_PROOF_SAMPLE)
const selected = ref('')
const notice = ref('')
const error = ref('')
const printed = ref(false)
let printTimer: number | undefined

const chosenRule = computed(() => escapeRecords.value.find((row) => Number(row.id) === Number(ruleRow.value)))
const current = computed(() => proofs.value.find((proof) => proof.id === selected.value))

function refresh() {
  proofs.value = listProofs()
  escapeRecords.value = eligibleEscapeRecords()
}

function message(text: string) {
  notice.value = text
  error.value = ''
  refresh()
}

function failure(cause: unknown) {
  error.value = cause instanceof Error ? cause.message : '核样办理失败'
  notice.value = ''
  refresh()
}

function create() {
  try {
    const proof = createProof({ escapeRow: Number(ruleRow.value), sample: sample.value })
    selected.value = proof.id
    message(`已开核样单 ${proof.id}，请进入打印预览逐项核对`)
  } catch (cause) { failure(cause) }
}

function pick(id: string) {
  selected.value = id
  printed.value = false
  notice.value = ''
  error.value = ''
}

function printPreview() {
  if (!current.value) return
  printed.value = false
  try {
    markProofPrinted(current.value.id)
  } catch (cause) {
    failure(cause)
    return
  }
  refresh()
  window.clearTimeout(printTimer)
  printTimer = window.setTimeout(() => { printed.value = true }, 250)
  window.print()
}

function confirm() {
  if (!current.value) return
  try {
    const proof = confirmProof(current.value.id)
    message(`核样 ${proof.id} 已完成浏览器打印预览核对`)
  } catch (cause) { failure(cause) }
}

function withdraw() {
  if (!current.value) return
  try {
    const proof = withdrawProof(current.value.id)
    message(`核样 ${proof.id} 已撤回；此后再开单只能选择仍已确认的转义记录`)
  } catch (cause) { failure(cause) }
}

refresh()
</script>

<template>
  <section class="page proof-page">
    <header class="page-head">
      <div>
        <h2>标牌核样</h2>
        <p class="page-desc">从已确认且适用于文本节点的转义记录开核样单，在浏览器打印预览核对后核样，再随交接材料送交发布值守。</p>
      </div>
      <RouterLink class="btn" to="/handover/materials">送交接材料</RouterLink>
    </header>

    <div class="proof-workbench">
      <form class="handover-form proof-form" @submit.prevent="create">
        <h3>开核样单</h3>
        <label>所依据的转义记录
          <select v-model="ruleRow" data-testid="proof-rule" required>
            <option value="">请选择已确认、适用于文本节点的记录</option>
            <option v-for="row in escapeRecords" :key="String(row.id)" :value="String(row.id)">
              #{{ row.id }} · {{ row['字符类别'] }} · {{ row['转义序列'] }} · {{ row['适用上下文'] }} · {{ row.status }}
            </option>
          </select>
        </label>
        <label>标牌正文 <input v-model="sample" data-testid="proof-sample" maxlength="200" /></label>
        <p v-if="chosenRule" class="page-desc">将记录原写法 {{ chosenRule['转义序列'] }}，印件同时保留原写法与记录编号。</p>
        <p v-if="!escapeRecords.length" class="warn-note">没有可开单的转义记录：需先登记并确认适用于文本节点的规则。</p>
        <button class="btn primary" type="submit" data-testid="proof-create" :disabled="!ruleRow">开核样单</button>
      </form>

      <aside class="proof-list-panel" aria-label="核样单列表">
        <h3>核样单</h3>
        <ul class="handover-list">
          <li v-for="proof in proofs" :key="proof.id">
            <button class="btn" type="button" :data-testid="`proof-item-${proof.id}`" @click="pick(proof.id)">
              {{ proof.id }} · {{ proof.sample }} · {{ proof.original }}
            </button>
            <span>{{ proof.status }}</span>
          </li>
          <li v-if="!proofs.length">暂无核样单</li>
        </ul>
      </aside>
    </div>

    <section v-if="current" class="proof-detail" data-testid="proof-detail">
      <header class="proof-detail-head">
        <h3>核样单 {{ current.id }} · {{ current.status }}</h3>
        <div class="page-actions">
          <button class="btn primary" type="button" data-testid="proof-print" @click="printPreview">在浏览器打印预览核对</button>
          <button class="btn" type="button" data-testid="proof-confirm" :disabled="current.status !== '待核样'" @click="confirm">确认核样</button>
          <button class="btn" type="button" data-testid="proof-withdraw" :disabled="current.status === '已撤回'" @click="withdraw">撤回核样</button>
        </div>
      </header>
      <p class="page-desc">打印时间 {{ current.printedAt ? new Date(current.printedAt).toLocaleString() : '尚未打印预览' }} ·
        核样时间 {{ current.confirmedAt ? new Date(current.confirmedAt).toLocaleString() : '尚未确认' }}<span v-if="current.withdrawnAt"> · 撤回时间 {{ new Date(current.withdrawnAt).toLocaleString() }}</span></p>
      <p v-if="printed" role="status" class="proof-hint" data-testid="proof-printed-hint">已打开打印预览，请核对印件范围后回到本页确认核样。</p>

      <!-- 只有这块核样进入打印范围：表单、列表与按钮都在此之外。 -->
      <article class="proof-print-area" data-testid="proof-print-area">
        <header class="proof-sheet-head">
          <span>标牌核样</span>
          <span>{{ current.id }}</span>
        </header>
        <div class="proof-sheet-body">
          <p>标牌正文</p>
          <p class="proof-artwork" data-testid="proof-artwork">{{ current.sample }}</p>
          <p class="page-desc">样文字形为「{{ current.glyph }}」；&amp; 在文本节点中始终是普通文本字符，不参与标签解析。</p>
        </div>
        <footer class="proof-sheet-meta">
          <p data-testid="proof-original">原写法 <span class="proof-mono">{{ current.original }}</span></p>
          <p data-testid="proof-basis">所依据记录 转义规则 #{{ current.rule.row }} · {{ current.rule.category }} · {{ current.rule.context }} · {{ current.rule.doc }}</p>
          <p>稿件 {{ current.rule.doc }} · 经办 {{ current.rule.editor }} · 登记 {{ current.rule.date }} · 核样 {{ current.id }}</p>
        </footer>
      </article>
    </section>

    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
