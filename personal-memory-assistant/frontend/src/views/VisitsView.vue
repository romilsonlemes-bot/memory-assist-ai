<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '../services/api'
const visits=ref([]), people=ref([]), error=ref(''), message=ref('')
const form=reactive({ assisted_user:'', person:'', recording_permission:false, draft_summary:'', approved_summary:'' })
function unwrap(data){return data?.results ?? data ?? []}
async function load(){try{const[v,p]=await Promise.all([api.get('/visits/'),api.get('/people/')]);visits.value=unwrap(v.data);people.value=unwrap(p.data);if(!form.person&&people.value.length){form.person=people.value[0].id;form.assisted_user=people.value[0].assisted_user}}catch(exc){error.value=exc.response?.data?.detail||'Unable to load visits.'}}
function sync(){const p=people.value.find(x=>x.id===Number(form.person));if(p)form.assisted_user=p.assisted_user}
async function createVisit(){try{await api.post('/visits/',form);message.value='Visit created.';form.draft_summary='';form.approved_summary='';await load()}catch(exc){error.value=JSON.stringify(exc.response?.data||'Unable to create visit.')}}
onMounted(load)
</script>
<template><div><h1>Visits</h1><p class="muted">Conversation content is optional. Recording permission must be explicit per session.</p><div v-if="error" class="alert error">{{error}}</div><div v-if="message" class="alert">{{message}}</div>
<form class="card form-grid" @submit.prevent="createVisit"><div><label>Person</label><select v-model="form.person" @change="sync" required><option v-for="p in people" :key="p.id" :value="p.id">{{p.name}}</option></select></div><div><label><input style="width:auto" type="checkbox" v-model="form.recording_permission" /> Recording permission granted</label></div><div class="full"><label>Draft summary</label><textarea v-model="form.draft_summary" placeholder="Unreviewed summaries must not be treated as established facts."></textarea></div><div class="full"><label>Approved summary</label><textarea v-model="form.approved_summary"></textarea></div><div class="full"><button class="button">Start visit record</button></div></form>
<div class="card" style="overflow-x:auto;margin-top:18px"><table><thead><tr><th>Person</th><th>Started</th><th>Recording</th><th>Approved summary</th></tr></thead><tbody><tr v-for="v in visits" :key="v.id"><td>{{v.person_name}}</td><td>{{new Date(v.started_at).toLocaleString()}}</td><td>{{v.recording_permission?'Allowed':'No'}}</td><td>{{v.approved_summary||'—'}}</td></tr><tr v-if="!visits.length"><td colspan="4" class="muted">No visits recorded.</td></tr></tbody></table></div>
</div></template>
