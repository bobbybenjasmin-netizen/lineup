// Optional on-device detectors. Everything else works without them.

const OBJECT_MODEL = 'efficientdet_lite0.tflite';
const FACE_MODEL = 'blaze_face_short_range.tflite';
const MIN_OBJECT_SCORE = 0.35;
const MIN_FACE_SCORE = 0.5;
const MAX_OBJECTS = 8;

let objectDetector = null;
let faceDetector = null;

// import() would resolve against this file, so page-relative URLs are made absolute first.
const absolute = (url) => new URL(url, document.baseURI).href.replace(/\/$/, '');

export async function loadDetectors({ bundleUrl, wasmBase, modelBase }) {
  try {
    const vision = await import(absolute(bundleUrl));
    const fileset = await vision.FilesetResolver.forVisionTasks(absolute(wasmBase));
    // CPU: it runs once per tap, and shouldn't compete with the camera preview for the phone's GPU.
    const options = (model) => ({
      baseOptions: { modelAssetPath: `${absolute(modelBase)}/${model}`, delegate: 'CPU' }, runningMode: 'IMAGE',
    });
    objectDetector = await vision.ObjectDetector.createFromOptions(fileset, {
      ...options(OBJECT_MODEL), scoreThreshold: MIN_OBJECT_SCORE, maxResults: MAX_OBJECTS,
    });
    faceDetector = await vision.FaceDetector.createFromOptions(fileset, {
      ...options(FACE_MODEL), minDetectionConfidence: MIN_FACE_SCORE,
    });
    return true;
  } catch {
    // Expected on old phones or an offline first run: the contract says to carry on without detectors.
    objectDetector?.close();
    objectDetector = null;
    return false;
  }
}

/** Faces and things found in the canvas, with boxes 0..1. Empty when the detectors aren't loaded. */
export function detect(canvas) {
  if (!objectDetector || !faceDetector) return [];
  const read = ({ detections }, fixedName) => detections.map(({ boundingBox: b, categories }) => ({
    name: fixedName ?? categories[0].categoryName,
    box: { x: b.originX / canvas.width, y: b.originY / canvas.height, w: b.width / canvas.width, h: b.height / canvas.height },
  }));
  try {
    return [...read(faceDetector.detect(canvas), 'face'), ...read(objectDetector.detect(canvas))];
  } catch {
    // A failed scan should still give suggestions from the picture itself.
    return [];
  }
}
