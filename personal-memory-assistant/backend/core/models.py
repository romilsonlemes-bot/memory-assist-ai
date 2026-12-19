import base64
import hashlib
import json

from cryptography.fernet import Fernet
from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone


class User(AbstractUser):
    class Role(models.TextChoices):
        CAREGIVER = "caregiver", "Caregiver"
        ASSISTED = "assisted", "Assisted user"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.CAREGIVER)
    caregiver = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="assisted_users"
    )

    def __str__(self):
        return self.get_full_name() or self.username


class TimeStampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Person(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        INACTIVE = "inactive", "Inactive"

    assisted_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="known_people")
    name = models.CharField(max_length=160)
    relationship = models.CharField(max_length=120)
    photo = models.ImageField(upload_to="people/", blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="people_created")

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["assisted_user", "status"], name="core_person_scope_idx")]

    def __str__(self):
        return f"{self.name} ({self.relationship})"


class FaceTemplate(TimeStampedModel):
    person = models.ForeignKey(Person, on_delete=models.CASCADE, related_name="face_templates")
    model_version = models.CharField(max_length=100, default="opencv-sface-2021dec")
    encrypted_descriptor = models.TextField()
    enrollment_date = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-enrollment_date"]

    @staticmethod
    def _fernet():
        digest = hashlib.sha256(settings.FACE_ENCRYPTION_SECRET.encode("utf-8")).digest()
        return Fernet(base64.urlsafe_b64encode(digest))

    def set_descriptor(self, values):
        payload = json.dumps([float(v) for v in values]).encode("utf-8")
        self.encrypted_descriptor = self._fernet().encrypt(payload).decode("utf-8")

    def get_descriptor(self):
        payload = self._fernet().decrypt(self.encrypted_descriptor.encode("utf-8"))
        return json.loads(payload.decode("utf-8"))


class Memory(TimeStampedModel):
    class ApprovalStatus(models.TextChoices):
        DRAFT = "draft", "Draft"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    person = models.ForeignKey(Person, on_delete=models.CASCADE, related_name="memories")
    assisted_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="memories")
    text = models.TextField()
    category = models.CharField(max_length=80, default="general")
    source = models.CharField(max_length=160, default="caregiver")
    memory_date = models.DateField(null=True, blank=True)
    approval_status = models.CharField(
        max_length=20, choices=ApprovalStatus.choices, default=ApprovalStatus.DRAFT
    )
    pinned = models.BooleanField(default=False)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="memories_created")
    approved_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="memories_approved"
    )

    class Meta:
        ordering = ["-pinned", "-memory_date", "-created_at"]
        indexes = [models.Index(fields=["assisted_user", "person", "approval_status"], name="core_memory_scope_idx")]

    def __str__(self):
        return self.text[:80]


class Consent(TimeStampedModel):
    class Scope(models.TextChoices):
        ENROLLMENT = "enrollment", "Face enrollment"
        RECORDING = "recording", "Conversation recording"
        STORAGE = "storage", "Memory storage"

    assisted_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="consents")
    person = models.ForeignKey(Person, null=True, blank=True, on_delete=models.CASCADE, related_name="consents")
    participant_name = models.CharField(max_length=160)
    scope = models.CharField(max_length=30, choices=Scope.choices)
    granted = models.BooleanField(default=True)
    granted_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    retention_days = models.PositiveIntegerField(default=365, validators=[MinValueValidator(1)])
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="consents_created")

    class Meta:
        ordering = ["-granted_at"]


class Visit(TimeStampedModel):
    assisted_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="visits")
    person = models.ForeignKey(Person, on_delete=models.CASCADE, related_name="visits")
    started_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)
    recording_permission = models.BooleanField(default=False)
    draft_summary = models.TextField(blank=True)
    approved_summary = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="visits_created")

    class Meta:
        ordering = ["-started_at"]


class AuditEvent(models.Model):
    actor = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_events")
    action = models.CharField(max_length=120)
    target_type = models.CharField(max_length=80)
    target_id = models.CharField(max_length=80, blank=True)
    occurred_at = models.DateTimeField(auto_now_add=True)
    outcome = models.CharField(max_length=40, default="success")
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-occurred_at"]
        indexes = [models.Index(fields=["occurred_at", "action"], name="core_audit_time_idx")]
