import { copyFile, mkdir } from "node:fs/promises";

const source = "node_modules/@vladmandic/face-api";
const target = "public/face-models";
await mkdir(target, { recursive: true });
for (const model of ["ssd_mobilenetv1", "face_landmark_68", "face_recognition"]) {
  for (const suffix of [".bin", "-weights_manifest.json"]) {
    const file = model + "_model" + suffix;
    await copyFile(source + "/model/" + file, target + "/" + file);
  }
}
await copyFile(source + "/LICENSE", target + "/LICENSE.txt");
