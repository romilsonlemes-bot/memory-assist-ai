<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '../services/api'

const consents = ref([]), people = ref([]), assistedUsers = ref([])
const error = ref(''), message = ref('')
const form = reactive({ assisted_user: '', person: '', participant_name: '', scope: 'enrollment', granted: true, retention_days: 365, notes: '' })
function unwrap(data) { return data?.results ?? data ?? [] }
async function load() {
  try {
    const [c,p,u] = await Promise.all([api.get('/consents/'), api.get('/people/'), api.get('/assisted-users/')])
    consents.value=unwrap(c.data); people.value=unwrap(p.data); assistedUsers.value=u.data
    if (!form.assisted_user && assistedUsers.value.length) form.assisted_user=assistedUsers.value[0].id
  } catch (exc) { error.value=exc.response?.data?.detail || 'Unable to load consents.' }
}
function syncPerson() {
  const person=people.value.find(p=>p.id===Number(form.person)); if (person) { form.assisted_user=person.assisted_user; form.participant_name=person.name }
}
async function createConsent() {
  error.value=''; message.value=''
  try { await api.post('/consents/', { ...form, person: form.person || null }); message.value='Consent record saved.'; await load() }
  catch (exc) { error.value=JSON.stringify(exc.response?.data || 'Unable to save consent.') }
}
async function revoke(c) {
  try { await api.patch(`/consents/${c.id}/`, { granted:false }); await load() }
  catch (exc) { error.value=exc.response?.data?.detail || 'Unable to revoke consent.' }
}
onMounted(load)
</script>

<template><div>
  <h1>Consents</h1><p class="muted">Record enrollment, recording, and memory-storage permission explicitly.</p>
  <div v-if="error" class="alert error">{{error}}</div><div v-if="message" class="alert">{{message}}</div>
  <form class="card form-grid" @submit.prevent="createConsent">
    <div><label>Person</label><select v-model="form.person" @change="syncPerson"><option value="">No linked person</option><option v-for="p in people" :key="p.id" :value="p.id">{{p.name}}</option></select></div>
    <div><label>Participant name</label><input v-model="form.participant_name" required /></div>
    <div><label>Scope</label><select v-model="form.scope"><option value="enrollment">Face enrollment</option><option value="recording">Conversation recording</option><option value="storage">Memory storage</option></select></div>
    <div><label>Retention days</label><input type="number" min="1" v-model.number="form.retention_days" /></div>
    <div class="full"><label>Notes</label><textarea v-model="form.notes"></textarea></div>
    <div class="full"><button class="button">Save consent</button></div>
  </form>
  <div class="card" style="overflow-x:auto; margin-top:18px"><table><thead><tr><th>Participant</th><th>Person</th><th>Scope</th><th>Status</th><th>Granted</th><th>Action</th></tr></thead><tbody>
    <tr v-for="c in consents" :key="c.id"><td>{{c.participant_name}}</td><td>{{c.person_name || '—'}}</td><td>{{c.scope}}</td><td><span class="tag" :class="c.granted && !c.revoked_at ? 'active':'inactive'">{{c.granted && !c.revoked_at ? 'Active':'Revoked'}}</span></td><td>{{new Date(c.granted_at).toLocaleString()}}</td><td><button v-if="c.granted && !c.revoked_at" class="button danger" @click="revoke(c)">Revoke</button></td></tr>
    <tr v-if="!consents.length"><td colspan="6" class="muted">No consent records.</td></tr>
  </tbody></table></div>
</div></template>
