<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { login } from '../stores/auth'

const router = useRouter()
const username = ref('caregiver')
const password = ref('DemoPass123!')
const error = ref('')
const loading = ref(false)

async function submit() {
  loading.value = true
  error.value = ''
  try {
    await login(username.value, password.value)
    router.push('/')
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to sign in. Check the username and password.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="login-page">
    <div class="card login-card">
      <h1>Personal Memory Assistant</h1>
      <p class="muted">Caregiver portal for the assistive prototype.</p>
      <div v-if="error" class="alert error">{{ error }}</div>
      <form @submit.prevent="submit" class="grid">
        <div>
          <label for="username">Username</label>
          <input id="username" v-model="username" autocomplete="username" />
        </div>
        <div>
          <label for="password">Password</label>
          <input id="password" v-model="password" type="password" autocomplete="current-password" />
        </div>
        <button class="button" :disabled="loading">{{ loading ? 'Signing in…' : 'Sign in' }}</button>
      </form>
      <p class="small muted" style="margin-top: 18px;">Demo: caregiver / DemoPass123!</p>
    </div>
  </section>
</template>
