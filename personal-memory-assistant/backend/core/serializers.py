from django.utils import timezone
from rest_framework import serializers

from .access import can_access_assisted_user
from .models import AuditEvent, Consent, Memory, Person, User, Visit


class UserSerializer(serializers.ModelSerializer):
    display_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "first_name", "last_name", "display_name", "role", "caregiver"]
        read_only_fields = ["id", "caregiver"]

    def get_display_name(self, obj):
        return obj.get_full_name() or obj.username


class AssistedUserSerializer(serializers.ModelSerializer):
    display_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "display_name"]

    def get_display_name(self, obj):
        return obj.get_full_name() or obj.username


class PersonSerializer(serializers.ModelSerializer):
    photo = serializers.SerializerMethodField()
    assisted_user_name = serializers.CharField(source="assisted_user.get_full_name", read_only=True)
    approved_memory_count = serializers.SerializerMethodField()
    face_enrolled = serializers.SerializerMethodField()

    class Meta:
        model = Person
        fields = [
            "id", "assisted_user", "assisted_user_name", "name", "relationship", "photo",
            "status", "notes", "approved_memory_count", "face_enrolled", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def get_photo(self, obj):
        return obj.photo.url if obj.photo else None

    def get_approved_memory_count(self, obj):
        return obj.memories.filter(approval_status=Memory.ApprovalStatus.APPROVED).count()

    def get_face_enrolled(self, obj):
        return obj.face_templates.exists()

    def validate_assisted_user(self, value):
        request = self.context.get("request")
        if request and not can_access_assisted_user(request.user, value.id):
            raise serializers.ValidationError("You do not have access to this assisted user.")
        return value


class MemorySerializer(serializers.ModelSerializer):
    person_name = serializers.CharField(source="person.name", read_only=True)

    class Meta:
        model = Memory
        fields = [
            "id", "person", "person_name", "assisted_user", "text", "category", "source",
            "memory_date", "approval_status", "pinned", "approved_by", "created_at", "updated_at",
        ]
        read_only_fields = ["approved_by", "created_at", "updated_at"]

    def validate(self, attrs):
        request = self.context.get("request")
        person = attrs.get("person") or getattr(self.instance, "person", None)
        assisted_user = attrs.get("assisted_user") or getattr(self.instance, "assisted_user", None)
        if person and assisted_user and person.assisted_user_id != assisted_user.id:
            raise serializers.ValidationError("Person and assisted user must belong to the same scope.")
        if request and assisted_user and not can_access_assisted_user(request.user, assisted_user.id):
            raise serializers.ValidationError("You do not have access to this assisted user.")
        return attrs

    def update(self, instance, validated_data):
        request = self.context.get("request")
        old_status = instance.approval_status
        instance = super().update(instance, validated_data)
        if instance.approval_status == Memory.ApprovalStatus.APPROVED and old_status != instance.approval_status:
            instance.approved_by = request.user if request else None
            instance.save(update_fields=["approved_by", "updated_at"])
        return instance


class ConsentSerializer(serializers.ModelSerializer):
    person_name = serializers.CharField(source="person.name", read_only=True)

    class Meta:
        model = Consent
        fields = [
            "id", "assisted_user", "person", "person_name", "participant_name", "scope", "granted",
            "granted_at", "revoked_at", "retention_days", "notes", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        request = self.context.get("request")
        assisted_user = attrs.get("assisted_user") or getattr(self.instance, "assisted_user", None)
        person = attrs.get("person") or getattr(self.instance, "person", None)
        if person and assisted_user and person.assisted_user_id != assisted_user.id:
            raise serializers.ValidationError("Person and assisted user must belong to the same scope.")
        if request and assisted_user and not can_access_assisted_user(request.user, assisted_user.id):
            raise serializers.ValidationError("You do not have access to this assisted user.")
        granted = attrs.get("granted", getattr(self.instance, "granted", True))
        if not granted and not attrs.get("revoked_at"):
            attrs["revoked_at"] = timezone.now()
        return attrs


class VisitSerializer(serializers.ModelSerializer):
    person_name = serializers.CharField(source="person.name", read_only=True)

    class Meta:
        model = Visit
        fields = [
            "id", "assisted_user", "person", "person_name", "started_at", "ended_at",
            "recording_permission", "draft_summary", "approved_summary", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        request = self.context.get("request")
        person = attrs.get("person") or getattr(self.instance, "person", None)
        assisted_user = attrs.get("assisted_user") or getattr(self.instance, "assisted_user", None)
        if person and assisted_user and person.assisted_user_id != assisted_user.id:
            raise serializers.ValidationError("Person and assisted user must belong to the same scope.")
        if request and assisted_user and not can_access_assisted_user(request.user, assisted_user.id):
            raise serializers.ValidationError("You do not have access to this assisted user.")
        return attrs


class AuditEventSerializer(serializers.ModelSerializer):
    actor_name = serializers.SerializerMethodField()

    class Meta:
        model = AuditEvent
        fields = ["id", "actor", "actor_name", "action", "target_type", "target_id", "occurred_at", "outcome", "details"]

    def get_actor_name(self, obj):
        if not obj.actor:
            return "System"
        return obj.actor.get_full_name() or obj.actor.username
