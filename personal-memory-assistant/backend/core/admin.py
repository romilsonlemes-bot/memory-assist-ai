from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import AuditEvent, Consent, FaceTemplate, Memory, Person, User, Visit

admin.site.register(User, UserAdmin)
admin.site.register(Person)
admin.site.register(FaceTemplate)
admin.site.register(Memory)
admin.site.register(Consent)
admin.site.register(Visit)
admin.site.register(AuditEvent)
