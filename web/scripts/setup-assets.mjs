// Copies the MediaPipe WASM runtime and hand model into public/ so the app
// runs fully locally (no CDN calls at runtime).
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const model = join(out, 'hand_landmarker.task');
const pythonModel = join(root, '..', 'models', 'hand_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';

mkdirSync(out, { recursive: true });
cpSync(wasmSrc, join(out, 'wasm'), { recursive: true });

if (!existsSync(model)) {
  if (existsSync(pythonModel)) {
    copyFileSync(pythonModel, model);
  } else {
    console.log('Downloading hand landmark model...');
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`Model download failed: ${res.status}`);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(model, Buffer.from(await res.arrayBuffer()));
  }
}
console.log('MediaPipe assets ready in public/mediapipe');
