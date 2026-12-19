<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '../services/api'

const people = ref([])
const assistedUsers = ref([])
const error = ref('')
const message = ref('')
const showForm = ref(false)
const enrollFiles = reactive({})
const form = reactive({ assisted_user: '', name: '', relationship: '', status: 'active', notes: '' })

function unwrap(data) { return data?.results ?? data ?? [] }

async function load() {
  error.value = ''
  try {
    const [peopleResponse, assistedResponse] = await Promise.all([
      api.get('/people/'), api.get('/assisted-users/')
    ])
    people.value = unwrap(peopleResponse.data)
    assistedUsers.value = assistedResponse.data
    if (!form.assisted_user && assistedUsers.value.length) form.assisted_user = assistedUsers.value[0].id
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to load people.'
  }
}

async function createPerson() {
  error.value = ''; message.value = ''
  try {
    await api.post('/people/', form)
    Object.assign(form, { assisted_user: assistedUsers.value[0]?.id || '', name: '', relationship: '', status: 'active', notes: '' })
    showForm.value = false
    message.value = 'Person added successfully.'
    await load()
  } catch (exc) {
    error.value = JSON.stringify(exc.response?.data || 'Unable to create the person.')
  }
}

async function editPerson(person) {
  const name = prompt('Name', person.name)
  if (name === null) return
  const relationship = prompt('Relationship', person.relationship)
  if (relationship === null) return
  const notes = prompt('Notes', person.notes || '')
  if (notes === null) return
  try {
    await api.patch(`/people/${person.id}/`, { name, relationship, notes })
    message.value = 'Person updated successfully.'
    await load()
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to update the person.'
  }
}

async function removePerson(person) {
  if (!confirm(`Delete ${person.name}? This also removes related face templates and memories.`)) return
  try { await api.delete(`/people/${person.id}/`); await load() }
  catch (exc) { error.value = exc.response?.data?.detail || 'Unable to delete the person.' }
}

async function enrollFace(person) {
  const file = enrollFiles[person.id]
  if (!file) { error.value = 'Select a clear image before enrolling a face.'; return }
  const body = new FormData(); body.append('image', file)
  error.value = ''; message.value = ''
  try {
    const { data } = await api.post(`/people/${person.id}/enroll-face/`, body)
    message.value = data.detail
    await load()
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to enroll the face.'
  }
}

onMounted(load)
</script>

<template>
  <div>
    <h1>People</h1>
    <p class="muted">Manage familiar people who have been explicitly enrolled for an assisted user.</p>
    <div v-if="error" class="alert error">{{ error }}</div>
    <div v-if="message" class="alert">{{ message }}</div>
    <div class="toolbar"><button class="button" @click="showForm = !showForm">{{ showForm ? 'Close form' : 'Add person' }}</button></div>

    <form v-if="showForm" class="card form-grid" @submit.prevent="createPerson">
      <div><label>Assisted user</label><select v-model="form.assisted_user" required><option v-for="u in assistedUsers" :key="u.id" :value="u.id">{{ u.display_name }}</option></select></div>
      <div><label>Name</label><input v-model="form.name" required /></div>
      <div><label>Relationship</label><input v-model="form.relationship" placeholder="Daughter, friend, neighbor…" required /></div>
      <div><label>Status</label><select v-model="form.status"><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
      <div class="full"><label>Notes</label><textarea v-model="form.notes" placeholder="Do not store unnecessary sensitive information."></textarea></div>
      <div class="full"><button class="button">Save person</button></div>
    </form>

    <div class="card" style="overflow-x:auto; margin-top:18px;">
      <table>
        <thead><tr><th>Photo</th><th>Name</th><th>Relationship</th><th>Memories</th><th>Face template</th><th>Enroll / actions</th></tr></thead>
        <tbody>
          <tr v-for="person in people" :key="person.id">
            <td><img v-if="person.photo" class="photo-thumb" :src="person.photo" alt="Enrolled person" /><div v-else class="photo-thumb"></div></td>
            <td><strong>{{ person.name }}</strong><div><span class="tag" :class="person.status">{{ person.status }}</span></div></td>
            <td>{{ person.relationship }}</td>
            <td>{{ person.approved_memory_count }}</td>
            <td>{{ person.face_enrolled ? 'Enrolled' : 'Not enrolled' }}</td>
            <td>
              <div class="inline-actions">
                <input type="file" accept="image/*" style="max-width:220px" @change="enrollFiles[person.id] = $event.target.files[0]" />
                <button class="button secondary" type="button" @click="enrollFace(person)">Enroll face</button>
                <button class="button secondary" type="button" @click="editPerson(person)">Edit</button>
                <button class="button danger" type="button" @click="removePerson(person)">Delete</button>
              </div>
              <div class="small muted" style="margin-top:6px">Active face-enrollment consent is required.</div>
            </td>
          </tr>
          <tr v-if="!people.length"><td colspan="6" class="muted">No people available.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
