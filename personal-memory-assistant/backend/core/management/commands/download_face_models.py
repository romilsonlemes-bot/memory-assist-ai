from django.core.management.base import BaseCommand, CommandError
from core.services.face_recognition import download_models


class Command(BaseCommand):
    help = "Download OpenCV YuNet and SFace models used by the face-recognition prototype."

    def handle(self, *args, **options):
        try:
            yunet, sface = download_models()
        except Exception as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f"YuNet: {yunet}"))
        self.stdout.write(self.style.SUCCESS(f"SFace: {sface}"))
