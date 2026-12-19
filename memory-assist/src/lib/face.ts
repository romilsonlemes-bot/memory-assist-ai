type FaceAPI = typeof import("@vladmandic/face-api/dist/face-api.esm.js");
let loading: Promise<FaceAPI> | undefined;

async function models() {
  const api = await import("@vladmandic/face-api/dist/face-api.esm.js");
  await Promise.all([api.nets.ssdMobilenetv1, api.nets.faceLandmark68Net, api.nets.faceRecognitionNet]
    .map(net => net.loadFromUri("/face-models")));
  return api;
}

export async function describe(source: HTMLCanvasElement) {
  const api = await (loading ??= models().catch(() => {
    loading = undefined;
    throw new Error("Could not load recognition models. Retry or choose a photo manually.");
  }));
  const detections = await api.detectAllFaces(source, new api.SsdMobilenetv1Options({ minConfidence: 0.5 }));
  if (!detections.length) throw new Error("No face found. Try a clear, well-lit front view.");
  if (detections.length !== 1) throw new Error("More than one face found. Use a view of just one person.");
  const face = detections[0];
  if (face.score < 0.8 || Math.min(face.box.width, face.box.height) < 72)
    throw new Error("The face is unclear or too small. Try a closer view.");
  // Only compute a descriptor after the single-face and quality checks.
  const result = await api.detectSingleFace(source, new api.SsdMobilenetv1Options({ minConfidence: 0.8 }))
    .withFaceLandmarks().withFaceDescriptor();
  if (!result) throw new Error("Could not read this face. Try again.");
  return Array.from(result.descriptor);
}
