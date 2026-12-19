<script setup>
import { onMounted, ref } from 'vue'
import api from '../services/api'

const data = ref(null)
const error = ref('')

async function load() {
  try {
    const response = await api.get('/dashboard/')
    data.value = response.data
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to load the dashboard.'
  }
}

onMounted(load)
</script>

<template>
  <div>
    <h1>Dashboard</h1>
    <p class="muted">A safe overview of enrolled people, approved memories, permissions, and visits.</p>
    <div v-if="error" class="alert error">{{ error }}</div>
    <template v-if="data">
      <section class="grid stats">
        <div class="card"><span class="muted">Active people</span><div class="stat-value">{{ data.people }}</div></div>
        <div class="card"><span class="muted">Approved memories</span><div class="stat-value">{{ data.approved_memories }}</div></div>
        <div class="card"><span class="muted">Pending memories</span><div class="stat-value">{{ data.pending_memories }}</div></div>
        <div class="card"><span class="muted">Active consents</span><div class="stat-value">{{ data.active_consents }}</div></div>
        <div class="card"><span class="muted">Visits</span><div class="stat-value">{{ data.visits }}</div></div>
      </section>
      <section class="grid two-column">
        <div class="card">
          <h2>Recently added people</h2>
          <table>
            <thead><tr><th>Name</th><th>Relationship</th><th>Face</th></tr></thead>
            <tbody>
              <tr v-for="person in data.recent_people" :key="person.id">
                <td>{{ person.name }}</td><td>{{ person.relationship }}</td>
                <td>{{ person.face_enrolled ? 'Enrolled' : 'Not enrolled' }}</td>
              </tr>
              <tr v-if="!data.recent_people.length"><td colspan="3" class="muted">No people yet.</td></tr>
            </tbody>
          </table>
        </div>
        <div class="card">
          <h2>Recent memories</h2>
          <div v-for="memory in data.recent_memories" :key="memory.id" style="margin-bottom: 14px;">
            <strong>{{ memory.person_name }}</strong>
            <div>{{ memory.text }}</div>
            <span class="tag" :class="memory.approval_status">{{ memory.approval_status }}</span>
          </div>
          <p v-if="!data.recent_memories.length" class="muted">No memories yet.</p>
        </div>
      </section>
    </template>
  </div>
</template>
