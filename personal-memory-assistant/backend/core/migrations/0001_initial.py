# Initial schema for the Personal Memory Assistant prototype.
import django.contrib.auth.models
import django.contrib.auth.validators
import django.core.validators
import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
    ]

    operations = [
        migrations.CreateModel(
            name="User",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("password", models.CharField(max_length=128, verbose_name="password")),
                ("last_login", models.DateTimeField(blank=True, null=True, verbose_name="last login")),
                ("is_superuser", models.BooleanField(default=False, help_text="Designates that this user has all permissions without explicitly assigning them.", verbose_name="superuser status")),
                ("username", models.CharField(error_messages={"unique": "A user with that username already exists."}, help_text="Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.", max_length=150, unique=True, validators=[django.contrib.auth.validators.UnicodeUsernameValidator()], verbose_name="username")),
                ("first_name", models.CharField(blank=True, max_length=150, verbose_name="first name")),
                ("last_name", models.CharField(blank=True, max_length=150, verbose_name="last name")),
                ("email", models.EmailField(blank=True, max_length=254, verbose_name="email address")),
                ("is_staff", models.BooleanField(default=False, help_text="Designates whether the user can log into this admin site.", verbose_name="staff status")),
                ("is_active", models.BooleanField(default=True, help_text="Designates whether this user should be treated as active. Unselect this instead of deleting accounts.", verbose_name="active")),
                ("date_joined", models.DateTimeField(default=django.utils.timezone.now, verbose_name="date joined")),
                ("role", models.CharField(choices=[("caregiver", "Caregiver"), ("assisted", "Assisted user")], default="caregiver", max_length=20)),
                ("caregiver", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="assisted_users", to="core.user")),
                ("groups", models.ManyToManyField(blank=True, help_text="The groups this user belongs to. A user will get all permissions granted to each of their groups.", related_name="user_set", related_query_name="user", to="auth.group", verbose_name="groups")),
                ("user_permissions", models.ManyToManyField(blank=True, help_text="Specific permissions for this user.", related_name="user_set", related_query_name="user", to="auth.permission", verbose_name="user permissions")),
            ],
            options={"abstract": False},
            managers=[("objects", django.contrib.auth.models.UserManager())],
        ),
        migrations.CreateModel(
            name="Person",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("name", models.CharField(max_length=160)),
                ("relationship", models.CharField(max_length=120)),
                ("photo", models.ImageField(blank=True, upload_to="people/")),
                ("status", models.CharField(choices=[("active", "Active"), ("inactive", "Inactive")], default="active", max_length=20)),
                ("notes", models.TextField(blank=True)),
                ("assisted_user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="known_people", to="core.user")),
                ("created_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="people_created", to="core.user")),
            ],
            options={"ordering": ["name"]},
        ),
        migrations.CreateModel(
            name="FaceTemplate",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("model_version", models.CharField(default="opencv-sface-2021dec", max_length=100)),
                ("encrypted_descriptor", models.TextField()),
                ("enrollment_date", models.DateTimeField(default=django.utils.timezone.now)),
                ("person", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="face_templates", to="core.person")),
            ],
            options={"ordering": ["-enrollment_date"]},
        ),
        migrations.CreateModel(
            name="Memory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("text", models.TextField()),
                ("category", models.CharField(default="general", max_length=80)),
                ("source", models.CharField(default="caregiver", max_length=160)),
                ("memory_date", models.DateField(blank=True, null=True)),
                ("approval_status", models.CharField(choices=[("draft", "Draft"), ("approved", "Approved"), ("rejected", "Rejected")], default="draft", max_length=20)),
                ("pinned", models.BooleanField(default=False)),
                ("approved_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="memories_approved", to="core.user")),
                ("assisted_user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="memories", to="core.user")),
                ("created_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="memories_created", to="core.user")),
                ("person", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="memories", to="core.person")),
            ],
            options={"ordering": ["-pinned", "-memory_date", "-created_at"]},
        ),
        migrations.CreateModel(
            name="Consent",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("participant_name", models.CharField(max_length=160)),
                ("scope", models.CharField(choices=[("enrollment", "Face enrollment"), ("recording", "Conversation recording"), ("storage", "Memory storage")], max_length=30)),
                ("granted", models.BooleanField(default=True)),
                ("granted_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("revoked_at", models.DateTimeField(blank=True, null=True)),
                ("retention_days", models.PositiveIntegerField(default=365, validators=[django.core.validators.MinValueValidator(1)])),
                ("notes", models.TextField(blank=True)),
                ("assisted_user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="consents", to="core.user")),
                ("created_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="consents_created", to="core.user")),
                ("person", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name="consents", to="core.person")),
            ],
            options={"ordering": ["-granted_at"]},
        ),
        migrations.CreateModel(
            name="Visit",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("started_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("ended_at", models.DateTimeField(blank=True, null=True)),
                ("recording_permission", models.BooleanField(default=False)),
                ("draft_summary", models.TextField(blank=True)),
                ("approved_summary", models.TextField(blank=True)),
                ("assisted_user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="visits", to="core.user")),
                ("created_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="visits_created", to="core.user")),
                ("person", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="visits", to="core.person")),
            ],
            options={"ordering": ["-started_at"]},
        ),
        migrations.CreateModel(
            name="AuditEvent",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("action", models.CharField(max_length=120)),
                ("target_type", models.CharField(max_length=80)),
                ("target_id", models.CharField(blank=True, max_length=80)),
                ("occurred_at", models.DateTimeField(auto_now_add=True)),
                ("outcome", models.CharField(default="success", max_length=40)),
                ("details", models.JSONField(blank=True, default=dict)),
                ("actor", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="audit_events", to="core.user")),
            ],
            options={"ordering": ["-occurred_at"]},
        ),
        migrations.AddIndex(model_name="person", index=models.Index(fields=["assisted_user", "status"], name="core_person_scope_idx")),
        migrations.AddIndex(model_name="memory", index=models.Index(fields=["assisted_user", "person", "approval_status"], name="core_memory_scope_idx")),
        migrations.AddIndex(model_name="auditevent", index=models.Index(fields=["occurred_at", "action"], name="core_audit_time_idx")),
    ]
