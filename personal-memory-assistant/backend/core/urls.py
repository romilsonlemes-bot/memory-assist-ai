from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AuditEventViewSet,
    ConsentViewSet,
    MemoryViewSet,
    PersonViewSet,
    VisitViewSet,
    assisted_users,
    dashboard,
    health,
    me,
    manual_confirm,
    recognize,
)

router = DefaultRouter()
router.register("people", PersonViewSet, basename="people")
router.register("memories", MemoryViewSet, basename="memories")
router.register("consents", ConsentViewSet, basename="consents")
router.register("visits", VisitViewSet, basename="visits")
router.register("audit-events", AuditEventViewSet, basename="audit-events")

urlpatterns = [
    path("health/", health),
    path("me/", me),
    path("assisted-users/", assisted_users),
    path("dashboard/", dashboard),
    path("recognition/match/", recognize),
    path("recognition/manual-confirm/", manual_confirm),
    path("", include(router.urls)),
]
