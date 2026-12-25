// Converts face landmarks into gaze directions. Pure maths, testable without a browser.

const EYE_YAW = (32 * Math.PI) / 180; // largest sideways rotation of the eye
const EYE_PITCH = (26 * Math.PI) / 180;

/**
 * matrix: 4x4 head pose, column by column (x right, y up, z towards the camera)
 * look: eye position in the head, side and up from -1 to 1 each, side positive to the right of the picture
 * Returns the gaze as a unit vector: x right, y up, z towards the camera.
 */
export function gazeVector(matrix, { side, up }) {
  const yaw = side * EYE_YAW;
  const pitch = up * EYE_PITCH;
  const v = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const out = [0, 1, 2].map((r) => matrix[r] * v[0] + matrix[4 + r] * v[1] + matrix[8 + r] * v[2]);
  const l = Math.hypot(...out) || 1;
  return { x: out[0] / l, y: out[1] / l, z: out[2] / l };
}

/** Bridges small gaps (blinking, blurred frames), then smooths. */
export function smooth(values, maxGap = 10, sigma = 1.6) {
  const v = values.slice();
  let last = -1;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue;
    if (last >= 0 && i - last > 1 && i - last <= maxGap + 1) {
      for (let j = last + 1; j < i; j++) v[j] = v[last] + ((v[i] - v[last]) * (j - last)) / (i - last);
    }
    last = i;
  }
  const R = Math.ceil(sigma * 3);
  return v.map((x, i) => {
    if (x == null) return null;
    let s = 0, w = 0;
    for (let j = Math.max(0, i - R); j <= Math.min(v.length - 1, i + R); j++) {
      if (v[j] == null) continue;
      const k = Math.exp(-((j - i) ** 2) / (2 * sigma ** 2));
      s += v[j] * k;
      w += k;
    }
    return s / w;
  });
}

/**
 * Where does the gaze line end in the picture? eye in pixels, others: face centres of the other people.
 * A single picture does not show how far away the target is. If someone looks towards another
 * person, the line therefore ends level with them, otherwise after a fixed length.
 */
export function target(eye, gaze, others, width, height) {
  const flat = Math.hypot(gaze.x, gaze.y);
  if (flat < 0.2 && gaze.z > 0) return null; // looking into the camera
  let reach = (width * 0.45 * Math.min(1, flat * 1.3)) / flat;
  for (const o of others) {
    const k = (o.x - eye.x) / gaze.x;
    if (Math.abs(gaze.x) > 0.25 && k > 0) { reach = k; break; }
  }
  const dx = gaze.x * reach;
  const dy = -gaze.y * reach;
  const pad = width * 0.02;
  let k = 1;
  if (eye.x + dx < pad) k = Math.min(k, (pad - eye.x) / dx);
  if (eye.x + dx > width - pad) k = Math.min(k, (width - pad - eye.x) / dx);
  if (eye.y + dy < pad) k = Math.min(k, (pad - eye.y) / dy);
  if (eye.y + dy > height - pad) k = Math.min(k, (height - pad - eye.y) / dy);
  k = Math.max(0, k);
  return { x: eye.x + dx * k, y: eye.y + dy * k };
}
