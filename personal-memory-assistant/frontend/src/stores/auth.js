import { reactive } from 'vue'
import api from '../services/api'

export const authState = reactive({
  user: null,
  loaded: false
})

export async function loadUser() {
  if (!localStorage.getItem('access_token')) {
    authState.user = null
    authState.loaded = true
    return null
  }
  try {
    const { data } = await api.get('/me/')
    authState.user = data
    return data
  } catch (_) {
    authState.user = null
    return null
  } finally {
    authState.loaded = true
  }
}

export async function login(username, password) {
  const { data } = await api.post('/auth/token/', { username, password })
  localStorage.setItem('access_token', data.access)
  localStorage.setItem('refresh_token', data.refresh)
  return loadUser()
}

export function logout() {
  localStorage.removeItem('access_token')
  localStorage.removeItem('refresh_token')
  authState.user = null
}
