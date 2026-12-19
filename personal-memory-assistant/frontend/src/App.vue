<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { authState, logout } from './stores/auth'

const router = useRouter()
const signedIn = computed(() => Boolean(authState.user))
const name = computed(() => authState.user?.display_name || authState.user?.username || '')

function signOut() {
  logout()
  router.push('/login')
}
</script>

<template>
  <div class="app-shell">
    <header class="topbar" v-if="signedIn">
      <div>
        <strong>Personal Memory Assistant</strong>
        <span class="prototype-badge">Assistive prototype</span>
      </div>
      <div class="topbar-user">
        <span>{{ name }}</span>
        <button class="button ghost" @click="signOut">Sign out</button>
      </div>
    </header>

    <div class="layout" v-if="signedIn">
      <aside class="sidebar">
        <RouterLink to="/">Dashboard</RouterLink>
        <RouterLink to="/people">People</RouterLink>
        <RouterLink to="/memories">Memories</RouterLink>
        <RouterLink to="/recognition">Recognition</RouterLink>
        <RouterLink to="/consents">Consents</RouterLink>
        <RouterLink to="/visits">Visits</RouterLink>
        <RouterLink to="/audit">Audit</RouterLink>
      </aside>
      <main class="content"><RouterView /></main>
    </div>
    <main v-else><RouterView /></main>
  </div>
</template>
