<script setup lang="ts">
import { computed, ref } from 'vue'
import { internalReceipt, receivingDesks, receiveHandover, resolveHandover, type Desk } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'
import { ruleStatusFor, getProof } from '@/proofs/proofs'

const { ledger, notice, error, run } = useLedger()
const desk = ref<Desk>('早班')
const selected = ref('')
const explanation = ref('')
const transfers = computed(() => ledger.value.handovers.filter(r => r.desk === desk.value))
const active = computed(() => transfers.value.find(r => r.id === selected.value))
const title = (key: string) => ledger.value.materials.find(r => r.id === key)?.title ?? '已归档材料'

const slipStatus = computed(() => {
  const slip = active.value?.receipt?.proof
  return slip ? ruleStatusFor(slip.rule.row) : null
})
const proofCurrent = computed(() => {
  const slip = active.value?.receipt?.proof
  return slip ? getProof(slip.id)?.status ?? '已删除' : null
})
/** 实收核样在领取时已经校验；之后规则撤回仍可按这份核样采用放行，但核样单本身被撤回则须重核。 */
const canAdopt = computed(() => active.value?.state === '已领取' && !!active.value.receipt?.proof && proofCurrent.value === '已核样')

function receive() {
  run(() => receiveHandover(selected.value), '已领取材料并核对应实收正文')
}

function resolve(next: '已办结' | '已退回' | '待重核') {
  const message = next === '已办结' ? '已登记采用并办结，可下载实际回执核对依据'
    : next === '待重核' ? '已停在待重核，等待校对员另开核样'
    : '已退回交接'
  if (run(() => { resolveHandover(selected.value, next, explanation.value); return true }, message)) explanation.value = ''
}

async function exportReceipt() {
  const { downloadJson } = await import('@/handover/download')
  run(() => downloadJson('handover-receipt.json', internalReceipt(ledger.value, selected.value)), '内部回执已生成')
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>接班办理</h2><p class="page-desc">领取已核发材料、核对实收正文与核样，再登记采用、办结或退回。</p></div></header>
    <label>值守席 <select v-model="desk" @change="selected = ''; explanation = ''"><option v-for="name in receivingDesks" :key="name">{{ name }}</option></select></label>
    <ul class="handover-list">
      <li v-for="item in transfers" :key="item.id">
        <button class="btn" :data-testid="`handover-${item.id}`" @click="selected = item.id; explanation = ''">{{ title(item.materialId) }} · 第 {{ item.revision }} 版</button>
        <span>{{ item.state }}</span>
      </li>
      <li v-if="!transfers.length">这个席位暂无交接</li>
    </ul>
    <section v-if="active" class="handover-card" aria-label="本次交接" data-testid="active-handover">
      <h3>{{ title(active.materialId) }} · {{ active.state }}</h3>
      <button v-if="active.state === '待领取'" class="btn primary" data-testid="receive-handover" @click="receive">领取材料</button>
      <template v-if="active.receipt">
        <h4>第 {{ active.receipt.revision }} 版实收正文</h4>
        <p class="handover-body" data-testid="receipt-body">{{ active.receipt.body }}</p>
        <p v-if="active.receipt.source">来源 {{ active.receipt.source.title }} · {{ active.receipt.source.state }}</p>
        <article v-if="active.receipt.proof" class="proof-slip" data-testid="receipt-proof">
          <h4>实际收到核样 {{ active.receipt.proof.id }}</h4>
          <p class="proof-sample">标牌正文：<span class="proof-glyph">{{ active.receipt.proof.glyph }}</span> · 原写法 {{ active.receipt.proof.rule.sequence }}</p>
          <p>所依据记录：转义规则 #{{ active.receipt.proof.rule.row }} · {{ active.receipt.proof.rule.category }} · {{ active.receipt.proof.rule.context }} · {{ active.receipt.proof.rule.doc }}</p>
          <p>核样时刻 {{ new Date(active.receipt.proof.confirmedAt).toLocaleString() }} · 核样单当前 {{ proofCurrent }} · 规则当前 {{ slipStatus }}</p>
        </article>
        <article v-else class="proof-slip" data-testid="receipt-no-proof">
          <h4>未随材料收到核样</h4>
          <p>此交接只有交班说明正文，不能凭以办结印刷采用。</p>
        </article>
        <p v-if="active.receipt.adoption" class="proof-slip" data-testid="receipt-adoption">
          采用依据：核样 {{ active.receipt.adoption.proofId }} · 转义记录 #{{ active.receipt.adoption.ruleRow }} · {{ active.receipt.adoption.ruleSequence }}
        </p>
        <p v-if="active.receipt.resolution">办理说明 {{ active.receipt.resolution }}</p>
        <button class="btn" data-testid="download-receipt" @click="exportReceipt">下载内部回执</button>
      </template>
      <div v-if="active.state === '已领取'" class="handover-form">
        <p v-if="active.receipt?.proof && slipStatus !== '已确认'" class="warn-note" data-testid="pending-recheck">
          核样所依据的转义规则当前为「{{ slipStatus }}」。实收核样仍可按原写法放行，也可停在待重核；
          若需换用另一种原写法，请退回后由校对员用仍已确认的记录另开核样再送交。
        </p>
        <label>办理说明 <input v-model="explanation" maxlength="300" data-testid="resolution-note" /></label>
        <div>
          <button class="btn primary" data-testid="resolve-done" :disabled="!canAdopt" @click="resolve('已办结')">登记采用并办结</button>
          <button v-if="active.receipt?.proof" class="btn" data-testid="resolve-recheck" @click="resolve('待重核')">停在待重核</button>
          <button class="btn" data-testid="resolve-return" @click="resolve('已退回')">退回交接</button>
        </div>
      </div>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
