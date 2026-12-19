<script setup>
import { onMounted, ref } from 'vue'
import api from '../services/api'
const events=ref([]), error=ref('')
function unwrap(data){return data?.results??data??[]}
async function load(){try{const{data}=await api.get('/audit-events/');events.value=unwrap(data)}catch(exc){error.value=exc.response?.data?.detail||'Unable to load audit events.'}}
onMounted(load)
</script>
<template><div><h1>Audit events</h1><p class="muted">Security-relevant actions are recorded without storing raw sensitive content in the audit details.</p><div v-if="error" class="alert error">{{error}}</div><div class="card" style="overflow-x:auto"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Outcome</th><th>Details</th></tr></thead><tbody><tr v-for="e in events" :key="e.id"><td>{{new Date(e.occurred_at).toLocaleString()}}</td><td>{{e.actor_name}}</td><td>{{e.action}}</td><td>{{e.target_type}} #{{e.target_id}}</td><td>{{e.outcome}}</td><td><pre class="small">{{JSON.stringify(e.details,null,2)}}</pre></td></tr><tr v-if="!events.length"><td colspan="6" class="muted">No audit events.</td></tr></tbody></table></div></div></template>
