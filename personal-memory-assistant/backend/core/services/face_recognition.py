from pathlib import Path
import urllib.request

import cv2
import numpy as np
from django.conf import settings

YUNET_FILENAME = "face_detection_yunet_2023mar.onnx"
SFACE_FILENAME = "face_recognition_sface_2021dec.onnx"
YUNET_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
SFACE_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx"


class FaceModelError(RuntimeError):
    pass


def model_paths():
    base = Path(settings.FACE_MODELS_DIR)
    return base / YUNET_FILENAME, base / SFACE_FILENAME


def download_models():
    yunet, sface = model_paths()
    yunet.parent.mkdir(parents=True, exist_ok=True)
    for url, path in [(YUNET_URL, yunet), (SFACE_URL, sface)]:
        if not path.exists():
            urllib.request.urlretrieve(url, path)
    return yunet, sface


def _load_models():
    yunet, sface = model_paths()
    if not yunet.exists() or not sface.exists():
        raise FaceModelError(
            "Face recognition models are missing. Run 'python manage.py download_face_models' or enable model download in Docker."
        )
    detector = cv2.FaceDetectorYN.create(str(yunet), "", (320, 320), 0.85, 0.3, 5000)
    recognizer = cv2.FaceRecognizerSF.create(str(sface), "")
    return detector, recognizer


def decode_uploaded_image(uploaded_file):
    data = np.frombuffer(uploaded_file.read(), dtype=np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if image is None:
        raise FaceModelError("The uploaded file is not a valid image.")
    return image


def extract_descriptor(uploaded_file):
    detector, recognizer = _load_models()
    image = decode_uploaded_image(uploaded_file)
    height, width = image.shape[:2]
    detector.setInputSize((width, height))
    _, faces = detector.detect(image)
    if faces is None or len(faces) == 0:
        raise FaceModelError("No face was detected. Use a clear, front-facing image.")
    if len(faces) > 1:
        raise FaceModelError("More than one face was detected. Use an image containing only one person.")
    face = faces[0]
    aligned = recognizer.alignCrop(image, face)
    feature = recognizer.feature(aligned).flatten().astype(np.float32)
    norm = float(np.linalg.norm(feature))
    if norm == 0:
        raise FaceModelError("A valid facial descriptor could not be generated.")
    return (feature / norm).tolist()


def cosine_similarity(a, b):
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    if a.shape != b.shape:
        return -1.0
    denom = np.linalg.norm(a) * np.linalg.norm(b)
    if denom == 0:
        return -1.0
    return float(np.dot(a, b) / denom)
