from django.urls import reverse
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from .models import Memory, Person, User


class AccessScopeTests(APITestCase):
    def setUp(self):
        self.caregiver = User.objects.create_user(username="caregiver-test", password="pass12345", role=User.Role.CAREGIVER)
        self.assisted = User.objects.create_user(username="assisted-test", password="pass12345", role=User.Role.ASSISTED, caregiver=self.caregiver)
        self.other_caregiver = User.objects.create_user(username="other-caregiver", password="pass12345", role=User.Role.CAREGIVER)
        self.other_assisted = User.objects.create_user(username="other-assisted", password="pass12345", role=User.Role.ASSISTED, caregiver=self.other_caregiver)
        self.person = Person.objects.create(assisted_user=self.assisted, name="Known Person", relationship="Friend", created_by=self.caregiver)
        Person.objects.create(assisted_user=self.other_assisted, name="Hidden Person", relationship="Friend", created_by=self.other_caregiver)
        token = RefreshToken.for_user(self.caregiver).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def test_people_are_scoped_to_caregiver(self):
        response = self.client.get("/api/people/")
        self.assertEqual(response.status_code, 200)
        names = [item["name"] for item in response.data["results"]]
        self.assertEqual(names, ["Known Person"])

    def test_approved_memory_is_visible(self):
        Memory.objects.create(
            person=self.person,
            assisted_user=self.assisted,
            text="Approved fact",
            approval_status=Memory.ApprovalStatus.APPROVED,
            created_by=self.caregiver,
            approved_by=self.caregiver,
        )
        response = self.client.get("/api/memories/?approval_status=approved")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
