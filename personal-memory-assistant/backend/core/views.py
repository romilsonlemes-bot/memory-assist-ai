from django.db.models import Q
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .access import accessible_assisted_user_ids, can_access_assisted_user
from .audit import record_audit
from .models import AuditEvent, Consent, FaceTemplate, Memory, Person, User, Visit
from .serializers import (
    AssistedUserSerializer,
    AuditEventSerializer,
    ConsentSerializer,
    MemorySerializer,
    PersonSerializer,
    UserSerializer,
    VisitSerializer,
)
from .services.face_recognition import FaceModelError, cosine_similarity, extract_descriptor


class ScopedModelViewSet(viewsets.ModelViewSet):
    assisted_user_lookup = "assisted_user_id"

    def scoped_ids(self):
        return accessible_assisted_user_ids(self.request.user)

    def get_queryset(self):
        return super().get_queryset().filter(**{f"{self.assisted_user_lookup}__in": self.scoped_ids()})

    def perform_create(self, serializer):
        instance = serializer.save(created_by=self.request.user)
        record_audit(self.request.user, f"{instance.__class__.__name__.lower()}.create", instance)

    def perform_update(self, serializer):
        instance = serializer.save()
        record_audit(self.request.user, f"{instance.__class__.__name__.lower()}.update", instance)

    def perform_destroy(self, instance):
        model_name = instance.__class__.__name__.lower()
        pk = instance.pk
        record_audit(self.request.user, f"{model_name}.delete", instance)
        instance.delete()


class PersonViewSet(ScopedModelViewSet):
    queryset = Person.objects.select_related("assisted_user", "created_by").all()
    serializer_class = PersonSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        status_value = self.request.query_params.get("status")
        query = self.request.query_params.get("q")
        if status_value:
            qs = qs.filter(status=status_value)
        if query:
            qs = qs.filter(Q(name__icontains=query) | Q(relationship__icontains=query))
        return qs

    @action(detail=True, methods=["post"], url_path="enroll-face")
    def enroll_face(self, request, pk=None):
        person = self.get_object()
        consent_ok = person.consents.filter(scope=Consent.Scope.ENROLLMENT, granted=True, revoked_at__isnull=True).exists()
        if not consent_ok:
            return Response(
                {"detail": "Active face-enrollment consent is required before creating a face template."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        image = request.FILES.get("image")
        if not image:
            return Response({"detail": "An image file is required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            descriptor = extract_descriptor(image)
        except FaceModelError as exc:
            record_audit(request.user, "face.enroll", person, outcome="rejected", details={"reason": str(exc)})
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        template = FaceTemplate(person=person)
        template.set_descriptor(descriptor)
        template.save()
        if not person.photo:
            image.seek(0)
            person.photo.save(image.name, image, save=True)
        record_audit(request.user, "face.enroll", person, details={"model": template.model_version})
        return Response({"detail": "Face template enrolled successfully.", "template_id": template.id})


class MemoryViewSet(ScopedModelViewSet):
    queryset = Memory.objects.select_related("person", "assisted_user", "approved_by").all()
    serializer_class = MemorySerializer

    def get_queryset(self):
        qs = super().get_queryset()
        person_id = self.request.query_params.get("person")
        approval = self.request.query_params.get("approval_status")
        if person_id:
            qs = qs.filter(person_id=person_id)
        if approval:
            qs = qs.filter(approval_status=approval)
        return qs

    def perform_create(self, serializer):
        approval = serializer.validated_data.get("approval_status")
        approved_by = self.request.user if approval == Memory.ApprovalStatus.APPROVED else None
        instance = serializer.save(created_by=self.request.user, approved_by=approved_by)
        record_audit(self.request.user, "memory.create", instance)


class ConsentViewSet(ScopedModelViewSet):
    queryset = Consent.objects.select_related("person", "assisted_user").all()
    serializer_class = ConsentSerializer


class VisitViewSet(ScopedModelViewSet):
    queryset = Visit.objects.select_related("person", "assisted_user").all()
    serializer_class = VisitSerializer


class AuditEventViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = AuditEvent.objects.select_related("actor").all()
    serializer_class = AuditEventSerializer

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser:
            return super().get_queryset()
        allowed_ids = set(accessible_assisted_user_ids(user))
        allowed_target_ids = set(Person.objects.filter(assisted_user_id__in=allowed_ids).values_list("id", flat=True))
        return super().get_queryset().filter(
            Q(actor=user) | Q(target_type="User", target_id__in=[str(x) for x in allowed_ids]) |
            Q(target_type="Person", target_id__in=[str(x) for x in allowed_target_ids])
        )


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    return Response({"status": "ok", "service": "personal-memory-assistant-api"})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me(request):
    return Response(UserSerializer(request.user).data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def assisted_users(request):
    ids = accessible_assisted_user_ids(request.user)
    users = User.objects.filter(id__in=ids, role=User.Role.ASSISTED).order_by("first_name", "username")
    return Response(AssistedUserSerializer(users, many=True).data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard(request):
    ids = accessible_assisted_user_ids(request.user)
    people = Person.objects.filter(assisted_user_id__in=ids)
    memories = Memory.objects.filter(assisted_user_id__in=ids)
    consents = Consent.objects.filter(assisted_user_id__in=ids)
    visits = Visit.objects.filter(assisted_user_id__in=ids)
    payload = {
        "people": people.filter(status=Person.Status.ACTIVE).count(),
        "approved_memories": memories.filter(approval_status=Memory.ApprovalStatus.APPROVED).count(),
        "pending_memories": memories.filter(approval_status=Memory.ApprovalStatus.DRAFT).count(),
        "active_consents": consents.filter(granted=True, revoked_at__isnull=True).count(),
        "visits": visits.count(),
        "recent_people": PersonSerializer(people.order_by("-created_at")[:5], many=True, context={"request": request}).data,
        "recent_memories": MemorySerializer(memories.order_by("-created_at")[:5], many=True, context={"request": request}).data,
    }
    return Response(payload)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def manual_confirm(request):
    person_id = request.data.get("person")
    try:
        person = Person.objects.get(pk=int(person_id))
    except (Person.DoesNotExist, TypeError, ValueError):
        return Response({"detail": "A valid person ID is required."}, status=status.HTTP_400_BAD_REQUEST)
    if not can_access_assisted_user(request.user, person.assisted_user_id):
        return Response({"detail": "You do not have access to this person."}, status=status.HTTP_403_FORBIDDEN)
    memories = person.memories.filter(approval_status=Memory.ApprovalStatus.APPROVED).order_by("-pinned", "-memory_date", "-created_at")[:3]
    record_audit(request.user, "identity.manual_confirm", person, details={"source": "caregiver"})
    return Response({
        "status": "manual",
        "detail": "Identity selected manually by the caregiver.",
        "person": PersonSerializer(person, context={"request": request}).data,
        "memory_cues": MemorySerializer(memories, many=True, context={"request": request}).data,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def recognize(request):
    image = request.FILES.get("image")
    assisted_user_id = request.data.get("assisted_user")
    if not image or not assisted_user_id:
        return Response({"detail": "Both image and assisted_user are required."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        assisted_user_id = int(assisted_user_id)
    except (TypeError, ValueError):
        return Response({"detail": "assisted_user must be a valid numeric ID."}, status=status.HTTP_400_BAD_REQUEST)
    if not can_access_assisted_user(request.user, assisted_user_id):
        return Response({"detail": "You do not have access to this assisted user."}, status=status.HTTP_403_FORBIDDEN)
    try:
        query_descriptor = extract_descriptor(image)
    except FaceModelError as exc:
        return Response({"status": "abstain", "detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    candidates = []
    templates = FaceTemplate.objects.select_related("person").filter(
        person__assisted_user_id=assisted_user_id,
        person__status=Person.Status.ACTIVE,
    )
    for template in templates:
        try:
            score = cosine_similarity(query_descriptor, template.get_descriptor())
        except Exception:
            continue
        candidates.append((score, template.person))

    if not candidates:
        return Response({"status": "abstain", "detail": "No enrolled face templates are available for this assisted user."})

    candidates.sort(key=lambda item: item[0], reverse=True)
    best_score, best_person = candidates[0]
    second_score = candidates[1][0] if len(candidates) > 1 else -1.0
    margin = best_score - second_score

    from django.conf import settings
    if best_score < settings.FACE_MATCH_THRESHOLD or margin < settings.FACE_MATCH_MARGIN:
        record_audit(
            request.user,
            "face.match",
            best_person,
            outcome="abstain",
            details={"best_score": round(best_score, 4), "margin": round(margin, 4)},
        )
        return Response({
            "status": "abstain",
            "detail": "The match is not confident enough. Use manual selection or ask the caregiver for confirmation.",
            "best_score": round(best_score, 4),
            "margin": round(margin, 4),
        })

    memories = best_person.memories.filter(approval_status=Memory.ApprovalStatus.APPROVED).order_by("-pinned", "-memory_date", "-created_at")[:3]
    record_audit(
        request.user,
        "face.match",
        best_person,
        details={"score": round(best_score, 4), "margin": round(margin, 4)},
    )
    return Response({
        "status": "matched",
        "score": round(best_score, 4),
        "margin": round(margin, 4),
        "person": PersonSerializer(best_person, context={"request": request}).data,
        "memory_cues": MemorySerializer(memories, many=True, context={"request": request}).data,
    })
