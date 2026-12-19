<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '../services/api'

const memories = ref([])
const people = ref([])
const assistedUsers = ref([])
const error = ref('')
const message = ref('')
const showForm = ref(false)
const form = reactive({ assisted_user: '', person: '', text: '', category: 'general', source: 'caregiver', memory_date: '', approval_status: 'draft', pinned: false })

function unwrap(data) { return data?.results ?? data ?? [] }

async function load() {
  try {
    const [m, p, u] = await Promise.all([api.get('/memories/'), api.get('/people/'), api.get('/assisted-users/')])
    memories.value = unwrap(m.data); people.value = unwrap(p.data); assistedUsers.value = u.data
    if (!form.assisted_user && assistedUsers.value.length) form.assisted_user = assistedUsers.value[0].id
    if (!form.person && people.value.length) form.person = people.value[0].id
  } catch (exc) { error.value = exc.response?.data?.detail || 'Unable to load memories.' }
}

async function createMemory() {
  error.value = ''; message.value = ''
  const payload = { ...form, memory_date: form.memory_date || null }
  try {
    await api.post('/memories/', payload)
    message.value = 'Memory saved.'
    form.text = ''; form.memory_date = ''; form.approval_status = 'draft'; form.pinned = false
    showForm.value = false; await load()
  } catch (exc) { error.value = JSON.stringify(exc.response?.data || 'Unable to save memory.') }
}

async function approve(memory) {
  try { await api.patch(`/memories/${memory.id}/`, { approval_status: 'approved' }); await load() }
  catch (exc) { error.value = exc.response?.data?.detail || 'Unable to approve memory.' }
}

async function editMemory(memory) {
  const text = prompt('Memory text', memory.text)
  if (text === null) return
  const category = prompt('Category', memory.category)
  if (category === null) return
  try {
    await api.patch(`/memories/${memory.id}/`, { text, category })
    message.value = 'Memory updated.'
    await load()
  } catch (exc) { error.value = exc.response?.data?.detail || 'Unable to update memory.' }
}

async function removeMemory(memory) {
  if (!confirm('Delete this memory?')) return
  try { await api.delete(`/memories/${memory.id}/`); await load() }
  catch (exc) { error.value = exc.response?.data?.detail || 'Unable to delete memory.' }
}

function syncAssistedUser() {
  const person = people.value.find((p) => p.id === Number(form.person))
  if (person) form.assisted_user = person.assisted_user
}

onMounted(load)
</script>

<template>
  <div>
    <h1>Memories</h1>
    <p class="muted">Only approved memories are shown as identity cues during a recognized visit.</p>
    <div v-if="error" class="alert error">{{ error }}</div><div v-if="message" class="alert">{{ message }}</div>
    <div class="toolbar"><button class="button" @click="showForm = !showForm">{{ showForm ? 'Close form' : 'Add memory' }}</button></div>
    <form v-if="showForm" class="card form-grid" @submit.prevent="createMemory">
      <div><label>Person</label><select v-model="form.person" @change="syncAssistedUser" required><option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option></select></div>
      <div><label>Category</label><input v-model="form.category" /></div>
      <div><label>Source</label><input v-model="form.source" /></div>
      <div><label>Memory date</label><input type="date" v-model="form.memory_date" /></div>
      <div><label>Approval status</label><select v-model="form.approval_status"><option value="draft">Draft</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></div>
      <div><label><input style="width:auto" type="checkbox" v-model="form.pinned" /> Caregiver-pinned cue</label></div>
      <div class="full"><label>Memory text</label><textarea v-model="form.text" required></textarea></div>
      <div class="full"><button class="button">Save memory</button></div>
    </form>
    <div class="card" style="overflow-x:auto; margin-top:18px;">
      <table><thead><tr><th>Person</th><th>Memory</th><th>Category</th><th>Status</th><th>Pinned</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="m in memories" :key="m.id"><td>{{ m.person_name }}</td><td>{{ m.text }}</td><td>{{ m.category }}</td><td><span class="tag" :class="m.approval_status">{{ m.approval_status }}</span></td><td>{{ m.pinned ? 'Yes' : 'No' }}</td><td><div class="inline-actions"><button v-if="m.approval_status !== 'approved'" class="button secondary" @click="approve(m)">Approve</button><button class="button secondary" @click="editMemory(m)">Edit</button><button class="button danger" @click="removeMemory(m)">Delete</button></div></td></tr>
          <tr v-if="!memories.length"><td colspan="6" class="muted">No memories available.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
