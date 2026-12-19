<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import api from '../services/api'

const assistedUsers = ref([])
const people = ref([])
const assistedUser = ref('')
const manualPerson = ref('')
const image = ref(null)
const result = ref(null)
const error = ref('')
const loading = ref(false)
const cameraActive = ref(false)
const videoElement = ref(null)
let cameraStream = null

const manualCandidates = computed(() => people.value.filter((p) => p.assisted_user === Number(assistedUser.value)))

async function load() {
  try {
    const [usersResponse, peopleResponse] = await Promise.all([api.get('/assisted-users/'), api.get('/people/')])
    assistedUsers.value = usersResponse.data
    people.value = peopleResponse.data?.results ?? peopleResponse.data ?? []
    if (assistedUsers.value.length) assistedUser.value = assistedUsers.value[0].id
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Unable to load recognition data.'
  }
}

async function submitImage(file) {
  if (!file) { error.value = 'Select or capture a clear image first.'; return }
  loading.value = true
  error.value = ''
  result.value = null
  const body = new FormData()
  body.append('image', file)
  body.append('assisted_user', assistedUser.value)
  try {
    const { data } = await api.post('/recognition/match/', body)
    result.value = data
  } catch (exc) {
    const data = exc.response?.data
    if (data?.status === 'abstain') result.value = data
    else error.value = data?.detail || 'Recognition request failed.'
  } finally {
    loading.value = false
  }
}

async function recognize() {
  await submitImage(image.value)
}

async function startCamera() {
  error.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    error.value = 'Camera access is not supported by this browser.'
    return
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    cameraActive.value = true
    await new Promise((resolve) => setTimeout(resolve, 0))
    videoElement.value.srcObject = cameraStream
    await videoElement.value.play()
  } catch (exc) {
    error.value = 'Camera permission was denied or the camera is unavailable.'
  }
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop())
    cameraStream = null
  }
  cameraActive.value = false
}

async function captureAndRecognize() {
  const video = videoElement.value
  if (!video || !video.videoWidth || !video.videoHeight) {
    error.value = 'The camera is not ready yet.'
    return
  }
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d').drawImage(video, 0, 0)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) {
    error.value = 'The camera frame could not be captured.'
    return
  }
  const capturedFile = new File([blob], 'camera-capture.jpg', { type: 'image/jpeg' })
  image.value = capturedFile
  await submitImage(capturedFile)
}

async function manualLookup() {
  const person = people.value.find((p) => p.id === Number(manualPerson.value))
  if (!person) { error.value = 'Select a person for manual confirmation.'; return }
  error.value = ''
  try {
    const { data } = await api.post('/recognition/manual-confirm/', { person: person.id })
    result.value = data
  } catch (exc) {
    error.value = exc.response?.data?.detail || 'Manual lookup failed.'
  }
}

onMounted(load)
onUnmounted(stopCamera)
</script>

<template>
  <div>
    <h1>Recognition</h1>
    <p class="muted">The system returns a person only when the match passes both confidence and margin checks. Otherwise it safely abstains.</p>
    <div class="alert">Use consenting adults and fictional demo records only. This prototype is not a diagnostic or clinical system.</div>
    <div v-if="error" class="alert error">{{ error }}</div>

    <div class="card form-grid">
      <div><label>Assisted user</label><select v-model="assistedUser"><option v-for="u in assistedUsers" :key="u.id" :value="u.id">{{ u.display_name }}</option></select></div>
      <div><label>Visitor image</label><input type="file" accept="image/*" @change="image = $event.target.files[0]" /></div>
      <div class="full inline-actions">
        <button class="button" :disabled="loading" @click="recognize">{{ loading ? 'Checking…' : 'Check uploaded image' }}</button>
        <button v-if="!cameraActive" class="button secondary" type="button" @click="startCamera">Start camera</button>
        <button v-if="cameraActive" class="button secondary" type="button" :disabled="loading" @click="captureAndRecognize">Capture and check</button>
        <button v-if="cameraActive" class="button ghost" type="button" @click="stopCamera">Stop camera</button>
      </div>
      <div v-show="cameraActive" class="full">
        <video ref="videoElement" autoplay playsinline muted style="width:min(640px,100%);border-radius:12px;background:#111;"></video>
      </div>
    </div>

    <div class="card" style="margin-top: 18px;">
      <h2>Manual confirmation fallback</h2>
      <p class="muted">Use this only when the caregiver can confirm the visitor's identity.</p>
      <div class="toolbar">
        <select v-model="manualPerson" style="max-width: 360px;">
          <option value="">Select a familiar person</option>
          <option v-for="person in manualCandidates" :key="person.id" :value="person.id">{{ person.name }} — {{ person.relationship }}</option>
        </select>
        <button class="button secondary" @click="manualLookup">Confirm manually</button>
      </div>
    </div>

    <div v-if="result" style="margin-top: 20px;">
      <div v-if="result.status === 'matched' || result.status === 'manual'" class="identity-card">
        <span class="tag matched">{{ result.status === 'manual' ? 'Manual confirmation' : 'Confident match' }}</span>
        <h2>{{ result.person.name }}</h2>
        <p style="font-size:20px">{{ result.person.relationship }}</p>
        <p v-if="result.status === 'matched'" class="small muted">Similarity score: {{ result.score }} · margin: {{ result.margin }}</p>
        <p v-else class="small muted">{{ result.detail }}</p>
        <h3>Approved memory cues</h3>
        <div v-for="cue in result.memory_cues" :key="cue.id" class="memory-cue">{{ cue.text }}</div>
        <p v-if="!result.memory_cues.length" class="muted">No approved memory cues are available.</p>
      </div>
      <div v-else class="identity-card">
        <span class="tag abstain">Not sure</span>
        <h2>Identity not confirmed</h2>
        <p>{{ result.detail }}</p>
        <p class="muted">Use manual selection or ask the caregiver for confirmation.</p>
      </div>
    </div>
  </div>
</template>
