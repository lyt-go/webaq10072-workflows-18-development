<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  changeRelease, dispatchMaterial, listSourceRecords, materialKinds, receivingDesks,
  registerMaterial, revisionProofIssue, reviseMaterial, type Desk, type MaterialKind,
} from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'
import { listProofs, type ProofRecord } from '@/proofs/proofs'

const { ledger, notice, error, run } = useLedger()
const title = ref('')
const body = ref('')
const kind = ref<MaterialKind>('简报正文')
const source = ref('')
const proofRef = ref('')
const selected = ref('')
const desk = ref<Desk>('早班')
const keyword = ref('')
const records = ref<ReturnType<typeof listSourceRecords>>([])
const proofs = ref<ProofRecord[]>([])
const materials = computed(() => ledger.value.materials.filter(r => r.title.includes(keyword.value.trim())))
const current = computed(() => ledger.value.materials.find(r => r.id === selected.value))
const chosenProof = computed(() => proofs.value.find(r => r.id === proofRef.value))
const latestRevision = computed(() => current.value?.revisions[current.value.revisions.length - 1])
const latestIssue = computed(() => (latestRevision.value ? revisionProofIssue(latestRevision.value) : null))
const relatedSource = computed(() => (chosenProof.value ? `escape:${chosenProof.value.rule.row}` : undefined))

function loadRecords(silent = false) {
  if (silent) {
    try { records.value = listSourceRecords(); proofs.value = listProofs() } catch { /* 保持空列表 */ }
    return
  }
  run(() => { records.value = listSourceRecords(); proofs.value = listProofs() }, '已读取现有工作台记录与核样')
}

function pickProof() {
  const proof = proofs.value.find(r => r.id === proofRef.value)
  if (!proof) return
  source.value = `escape:${proof.rule.row}`
  if (!body.value.trim()) body.value = proof.sample
}

function clearProof() {
  proofRef.value = ''
}

function save() {
  const proof = chosenProof.value
  const record = source.value ? records.value.find(r => `${r.module}:${r.row}` === source.value) : undefined
  if (proof) {
    // 只有已核样且所依据规则仍已确认的核样才能随材料送交。
    if (proof.status !== '已核样') {
      run(() => { throw new Error(`核样 ${proof.id} 当前为「${proof.status}」，不能作为印刷依据送交`) }, '')
      return
    }
    if (!body.value.trim()) body.value = proof.sample
  }
  if (current.value) {
    if (run(() => { reviseMaterial(selected.value, body.value, record, proof?.id); return true }, '修订已登记')) {
      body.value = ''
      proofRef.value = ''
      source.value = ''
    }
  } else {
    const key = run(() => registerMaterial(title.value, kind.value, body.value, record, proof?.id), '材料已登记')
    if (key) {
      selected.value = key
      title.value = ''
      body.value = ''
      proofRef.value = ''
      source.value = ''
    }
  }
}

function edit(key: string) {
  selected.value = key
  body.value = ''
  source.value = ''
  proofRef.value = ''
}

onMounted(() => loadRecords(true))
</script>

<template>
  <section class="page handover-page">
    <header class="page-head">
      <div><h2>交接材料</h2><p class="page-desc">登记版本、关联审查记录与印刷核样，再核发给接班席。</p></div>
      <RouterLink class="btn" to="/handover/desk">接班办理</RouterLink>
    </header>
    <label>筛选材料标题 <input v-model="keyword" type="search" data-testid="material-search" /></label>
    <ul class="handover-list">
      <li v-for="item in materials" :key="item.id">
        <button class="btn" type="button" @click="edit(item.id)">{{ item.title }}</button>
        <span>{{ item.kind }} · {{ item.revisions.length }} 版</span>
      </li>
      <li v-if="!materials.length">暂无匹配的交接材料</li>
    </ul>
    <button type="button" class="btn" @click="edit('')">新建材料</button>
    <form class="handover-form" @submit.prevent="save">
      <h3>{{ current ? `修订 ${current.title}` : '登记材料' }}</h3>
      <template v-if="!current">
        <label>材料标题 <input v-model="title" required maxlength="80" /></label>
        <label>材料类别 <select v-model="kind"><option v-for="name in materialKinds" :key="name">{{ name }}</option></select></label>
      </template>
      <label>材料正文 <textarea v-model="body" required rows="5" maxlength="60000" /></label>
      <fieldset class="handover-fieldset">
        <legend>印刷核样（可选）</legend>
        <label>核样单 <select v-model="proofRef" data-testid="material-proof" @change="pickProof">
          <option value="">不关联核样（仅普通交班说明）</option>
          <option v-for="proof in proofs" :key="proof.id" :value="proof.id">
            {{ proof.id }} · 样文「{{ proof.sample }}」 · 依据 {{ proof.original }} · {{ proof.status }}
          </option>
        </select></label>
        <p v-if="chosenProof" class="page-desc" data-testid="material-proof-detail">
          核样 {{ chosenProof.id }}：样文「{{ chosenProof.sample }}」，印刷字形「{{ chosenProof.glyph }}」。
          所依据记录：转义规则 #{{ chosenProof.rule.row }} · {{ chosenProof.rule.category }} · {{ chosenProof.rule.sequence }} · {{ chosenProof.rule.context }}。
        </p>
        <button v-if="chosenProof" class="btn ghost" type="button" @click="clearProof">改为普通交班说明</button>
      </fieldset>
      <details open @toggle="($event.target as HTMLDetailsElement).open && loadRecords()">
        <summary>关联工作台原记录</summary>
        <label>来源记录 <select v-model="source" data-testid="material-source">
          <option value="">无关联</option>
          <option v-for="record in records" :key="`${record.module}:${record.row}`" :value="`${record.module}:${record.row}`">{{ record.title }} · {{ record.state }}</option>
        </select></label>
        <p v-if="relatedSource" class="page-desc">已按核样自动关联来源 {{ relatedSource }}。</p>
      </details>
      <button type="submit" class="btn primary" data-testid="material-save">{{ current ? '登记修订' : '登记材料' }}</button>
    </form>
    <section v-if="current" aria-label="材料版本">
      <h3>版本与送交</h3>
      <label>接班席 <select v-model="desk"><option v-for="name in receivingDesks" :key="name">{{ name }}</option></select></label>
      <p v-if="latestIssue" class="warn-note" data-testid="material-proof-issue">最新版本：{{ latestIssue }}</p>
      <article v-for="revision in current.revisions" :key="revision.number" class="handover-card">
        <h4>第 {{ revision.number }} 版 · {{ revision.state }}</h4>
        <p class="handover-body" data-testid="material-revision-body">{{ revision.body }}</p>
        <p v-if="revision.source">来源 {{ revision.source.title }} · {{ revision.source.state }}</p>
        <p v-if="revision.proofId">依据核样 {{ revision.proofId }}</p>
        <button v-if="revision.state === '草稿'" class="btn" @click="run(() => changeRelease(current!.id, revision.number, '已核发'), '版本已核发')">核发材料</button>
        <template v-if="revision.state === '已核发'">
          <button class="btn" @click="run(() => dispatchMaterial(current!.id, revision.number, desk), '已送交接班席')">送交接班席</button>
          <button class="btn" @click="run(() => changeRelease(current!.id, revision.number, '已撤回'), '已撤回核发')">撤回核发</button>
        </template>
      </article>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
