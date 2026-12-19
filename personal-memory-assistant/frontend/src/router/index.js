import { createRouter, createWebHistory } from 'vue-router'
import { authState, loadUser } from '../stores/auth'

import LoginView from '../views/LoginView.vue'
import DashboardView from '../views/DashboardView.vue'
import PeopleView from '../views/PeopleView.vue'
import MemoriesView from '../views/MemoriesView.vue'
import RecognitionView from '../views/RecognitionView.vue'
import ConsentsView from '../views/ConsentsView.vue'
import VisitsView from '../views/VisitsView.vue'
import AuditView from '../views/AuditView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { public: true } },
    { path: '/', component: DashboardView },
    { path: '/people', component: PeopleView },
    { path: '/memories', component: MemoriesView },
    { path: '/recognition', component: RecognitionView },
    { path: '/consents', component: ConsentsView },
    { path: '/visits', component: VisitsView },
    { path: '/audit', component: AuditView }
  ]
})

router.beforeEach(async (to) => {
  if (!authState.loaded) await loadUser()
  if (!to.meta.public && !authState.user) return '/login'
  if (to.path === '/login' && authState.user) return '/'
})

export default router
