from datetime import date
from django.core.management.base import BaseCommand
from core.models import Consent, Memory, Person, User


class Command(BaseCommand):
    help = "Create safe fictional demo users and records."

    def handle(self, *args, **options):
        caregiver, _ = User.objects.get_or_create(
            username="caregiver",
            defaults={"first_name": "Jordan", "last_name": "Lee", "role": User.Role.CAREGIVER, "email": "caregiver@example.test"},
        )
        caregiver.role = User.Role.CAREGIVER
        caregiver.set_password("DemoPass123!")
        caregiver.save()

        assisted, _ = User.objects.get_or_create(
            username="alex",
            defaults={"first_name": "Alex", "last_name": "Morgan", "role": User.Role.ASSISTED, "caregiver": caregiver},
        )
        assisted.role = User.Role.ASSISTED
        assisted.caregiver = caregiver
        assisted.set_password("DemoPass123!")
        assisted.save()

        sarah, _ = Person.objects.get_or_create(
            assisted_user=assisted,
            name="Sarah Morgan",
            defaults={"relationship": "Daughter", "notes": "Fictional demo record.", "created_by": caregiver},
        )
        Memory.objects.get_or_create(
            person=sarah,
            assisted_user=assisted,
            text="Sarah usually visits on Sundays.",
            defaults={"category": "routine", "source": "caregiver", "approval_status": Memory.ApprovalStatus.APPROVED, "pinned": True, "created_by": caregiver, "approved_by": caregiver},
        )
        Memory.objects.get_or_create(
            person=sarah,
            assisted_user=assisted,
            text="Sarah enjoys gardening.",
            defaults={"category": "interest", "source": "caregiver", "approval_status": Memory.ApprovalStatus.APPROVED, "created_by": caregiver, "approved_by": caregiver},
        )
        Memory.objects.get_or_create(
            person=sarah,
            assisted_user=assisted,
            text="During the last fictional visit, you talked about her vacation.",
            defaults={"category": "visit", "source": "caregiver", "memory_date": date.today(), "approval_status": Memory.ApprovalStatus.APPROVED, "created_by": caregiver, "approved_by": caregiver},
        )
        Consent.objects.get_or_create(
            assisted_user=assisted,
            person=sarah,
            participant_name=sarah.name,
            scope=Consent.Scope.ENROLLMENT,
            defaults={"granted": True, "retention_days": 365, "notes": "Fictional demo consent.", "created_by": caregiver},
        )
        self.stdout.write(self.style.SUCCESS("Demo data ready. Login: caregiver / DemoPass123!"))
