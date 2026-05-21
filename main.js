// Third Thumb (Kieliba et al., Sci Robotics 2021) — software reproduction.
// Core idea reproduced: a supernumerary finger whose motion is driven by a body channel
// distinct from the host hand (here: contralateral index finger flexion), forming the
// minimal algorithmic substrate the original study used to probe body-representation
// changes after augmentation.

const videoEl = document.querySelector('.input_video');
const canvas = document.getElementById('output');
const ctx = canvas.getContext('2d');
const startBtn = document.getElementById('start');
const flexionEl = document.getElementById('flexion');
const grabbedEl = document.getElementById('grabbed');
const statusEl = document.getElementById('status');

const W = canvas.width;
const H = canvas.height;

// On-screen virtual objects to manipulate.
const objects = [
  { x: 380, y: 380, r: 38, color: '#ffcf3a', label: '' },
  { x: 640, y: 300, r: 58, color: '#4ec8ff', label: '' },
  { x: 900, y: 460, r: 32, color: '#9bff5e', label: '' },
  { x: 1080, y: 280, r: 46, color: '#ff8a5e', label: '' },
];
for (const o of objects) { o.grabbed = false; o.held = null; }

// --- Drum pads: a second interaction mode that showcases having an extra digit.
// Six pads at the bottom; any fingertip (natural or the 6th) triggers a note on
// entry. With 6 fingers per hand the user can play 6-note chords.
const PAD_W = 175, PAD_H = 110, PAD_GAP = 8;
const PAD_Y = 580;
const PAD_TOTAL = 6 * PAD_W + 5 * PAD_GAP;
const PAD_X0 = Math.round((1280 - PAD_TOTAL) / 2);
const PAD_FREQS = [261.63, 311.13, 349.23, 392.00, 466.16, 523.25]; // C Eb F G Bb C (pentatonic-ish)
const PAD_LABELS = ['C', 'D#', 'F', 'G', 'A#', 'C'];
const PAD_COLORS = ['#ff5577', '#ff944c', '#ffd454', '#7fdd54', '#54c8ff', '#a878ff'];
const pads = [];
for (let i = 0; i < 6; i++) {
  pads.push({
    x: PAD_X0 + i * (PAD_W + PAD_GAP),
    y: PAD_Y,
    w: PAD_W, h: PAD_H,
    freq: PAD_FREQS[i],
    color: PAD_COLORS[i],
    label: PAD_LABELS[i],
    flash: 0,
  });
}
// Edge-trigger state: which pad each "pointer" was over last frame.
const lastPadByPointer = {};

let audioCtx = null;
function playNote(freq, duration = 0.25) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.30, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

function padHitTest(point) {
  if (!point) return -1;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (point.x >= p.x && point.x < p.x + p.w &&
        point.y >= p.y && point.y < p.y + p.h) return i;
  }
  return -1;
}

function checkPad(point, pointerKey) {
  const hit = padHitTest(point);
  const last = lastPadByPointer[pointerKey];
  if (hit !== -1 && hit !== last) {
    pads[hit].flash = 14;
    playNote(pads[hit].freq);
  }
  lastPadByPointer[pointerKey] = hit;
}

function drawPads() {
  ctx.save();
  for (const p of pads) {
    const lit = p.flash > 0;
    ctx.fillStyle = lit ? '#ffffff' : p.color;
    ctx.globalAlpha = lit ? 0.95 : 0.55;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = lit ? '#fff' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = lit ? 3 : 1.5;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
    ctx.fillStyle = lit ? '#222' : 'rgba(255,255,255,0.85)';
    ctx.font = '600 26px system-ui, sans-serif';
    const tw = ctx.measureText(p.label).width;
    ctx.fillText(p.label, p.x + (p.w - tw) / 2, p.y + p.h / 2 + 9);
    if (p.flash > 0) p.flash--;
  }
  ctx.restore();
}

let latestFlexion = 0;
let latestSixthTip = null;

// Coordinate conversion: MediaPipe returns x in [0,1] of source image.
// We mirror the display horizontally so the user sees a selfie-style view.
function toCanvas(lm) {
  return { x: (1 - lm.x) * W, y: lm.y * H };
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// Estimate index-finger flexion from 2D landmarks of one hand.
// Heuristic: ratio of tip↔MCP distance over MCP↔PIP segment length.
// Robust to 2D projection because both quantities scale with apparent hand size.
// Calibrated against a typical front-facing webcam view. The "straight" ratio
// rarely reaches the geometric 3.0 because of slight finger curvature and 2D
// foreshortening, so we anchor the upper bound lower and add a deadzone so a
// naturally extended finger reads as 0.
const STRAIGHT_RATIO = 2.55;
const CURLED_RATIO = 1.10;
const DEADZONE = 0.10;
function computeIndexFlexion(hand) {
  const mcp = hand[5], pip = hand[6], tip = hand[8];
  const ref = Math.hypot(pip.x - mcp.x, pip.y - mcp.y);
  if (ref < 1e-4) return 0;
  const d = Math.hypot(tip.x - mcp.x, tip.y - mcp.y);
  const ratio = d / ref;
  const raw = (STRAIGHT_RATIO - ratio) / (STRAIGHT_RATIO - CURLED_RATIO);
  const clipped = Math.max(0, Math.min(1, raw));
  if (clipped < DEADZONE) return 0;
  return (clipped - DEADZONE) / (1 - DEADZONE);
}

// Forward-kinematics for the 6th finger.
// Attached to the radial (thumb) side of the left hand; 3 phalanges; curls toward
// the palm with a total angle scaled by `flexion`.
function computeSixthFinger(leftHand, flexion) {
  const wrist = toCanvas(leftHand[0]);
  const midMcp = toCanvas(leftHand[9]);
  const thumbCmc = toCanvas(leftHand[1]);

  const ax = midMcp.x - wrist.x;
  const ay = midMcp.y - wrist.y;
  const handScale = Math.hypot(ax, ay) || 1;
  const axis = { x: ax / handScale, y: ay / handScale };

  // Pure perpendicular components: radial (toward natural thumb) and ulnar (away).
  const perpA = { x: -axis.y, y: axis.x };
  const perpB = { x: axis.y, y: -axis.x };
  const towardThumb = { x: thumbCmc.x - midMcp.x, y: thumbCmc.y - midMcp.y };
  const dotA = perpA.x * towardThumb.x + perpA.y * towardThumb.y;
  const radialPerp = dotA > 0 ? perpA : perpB; // toward natural thumb
  const ulnarPerp = dotA > 0 ? perpB : perpA;  // toward pinky side (palm-curl direction)

  // Anchor pushed further radially so the 6th finger lives clearly outside the
  // natural thumb's territory — otherwise the thumb is always the nearest tip.
  const base = {
    x: thumbCmc.x + radialPerp.x * handScale * 0.32,
    y: thumbCmc.y + radialPerp.y * handScale * 0.32,
  };

  // Resting direction: ~75° from hand-axis (strongly outward). This gives the
  // user a wide outward range and ensures the curl sweeps across the natural
  // fingertips on its way in, so partners other than the thumb are reachable.
  let cur = { x: axis.x * 0.30 + radialPerp.x * 0.95, y: axis.y * 0.30 + radialPerp.y * 0.95 };
  const cl = Math.hypot(cur.x, cur.y) || 1;
  cur = { x: cur.x / cl, y: cur.y / cl };

  // Segments — proportionate to a real thumb (~86% of hand length total).
  const segLens = [handScale * 0.38, handScale * 0.28, handScale * 0.20];
  // Total curl ≈ 195° at full flexion. Curl rolls toward ulnar (across the palm).
  const jointAngles = [flexion * 1.2, flexion * 1.3, flexion * 0.9];

  const joints = [base];
  for (let i = 0; i < 3; i++) {
    const pA = { x: -cur.y, y: cur.x };
    const pB = { x: cur.y, y: -cur.x };
    const dA = pA.x * ulnarPerp.x + pA.y * ulnarPerp.y;
    const localPerp = dA > 0 ? pA : pB;

    const t = jointAngles[i];
    const next = {
      x: Math.cos(t) * cur.x + Math.sin(t) * localPerp.x,
      y: Math.cos(t) * cur.y + Math.sin(t) * localPerp.y,
    };
    cur = next;

    const last = joints[joints.length - 1];
    joints.push({ x: last.x + cur.x * segLens[i], y: last.y + cur.y * segLens[i] });
  }
  return joints; // [base, j1, j2, tip]
}

function drawSixthFinger(joints) {
  // Soft shadow first.
  ctx.save();
  ctx.shadowColor = 'rgba(255,68,170,0.45)';
  ctx.shadowBlur = 18;
  ctx.strokeStyle = '#ff44aa';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(joints[0].x, joints[0].y);
  for (let i = 1; i < joints.length; i++) ctx.lineTo(joints[i].x, joints[i].y);
  ctx.stroke();
  ctx.restore();

  // Joint dots.
  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    ctx.fillStyle = i === joints.length - 1 ? '#fff' : '#ffd0ec';
    ctx.beginPath();
    ctx.arc(j.x, j.y, i === joints.length - 1 ? 12 : 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

const HAND_EDGES = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17],
];

function drawHandSkeleton(hand, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const [a, b] of HAND_EDGES) {
    const pa = toCanvas(hand[a]);
    const pb = toCanvas(hand[b]);
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
  }
  ctx.stroke();
  ctx.fillStyle = color;
  for (const lm of hand) {
    const p = toCanvas(lm);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawObjects() {
  for (const o of objects) {
    ctx.save();
    ctx.shadowColor = o.grabbed ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = o.grabbed ? 24 : 10;
    ctx.fillStyle = o.color;
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (o.grabbed) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// Natural-fingertip landmark indices: thumb, index, middle, ring, pinky.
const NAT_TIPS = [4, 8, 12, 16, 20];

function updateObjects(leftHand, sixthTip) {
  if (!leftHand || !sixthTip) {
    for (const o of objects) { o.grabbed = false; o.partnerTip = null; }
    return;
  }

  // Find the natural fingertip closest to the 6th tip — that's the opposing
  // digit for this frame's pinch.
  let bestIdx = 4, bestDist = Infinity;
  for (const idx of NAT_TIPS) {
    const p = toCanvas(leftHand[idx]);
    const d = dist(p, sixthTip);
    if (d < bestDist) { bestDist = d; bestIdx = idx; }
  }
  const partner = toCanvas(leftHand[bestIdx]);
  const pinch = { x: (sixthTip.x + partner.x) / 2, y: (sixthTip.y + partner.y) / 2 };
  const pinchSpan = bestDist;

  // Update held objects first.
  for (const o of objects) {
    if (o.grabbed) {
      if (pinchSpan > o.r * 3.2) {
        o.grabbed = false;
        o.partnerTip = null;
      } else {
        o.x = pinch.x; o.y = pinch.y;
        o.partnerTip = bestIdx;
      }
    }
  }
  // Then try to grab a new object.
  for (const o of objects) {
    if (o.grabbed) continue;
    if (dist(pinch, o) < o.r * 1.1 && pinchSpan < o.r * 2.4) {
      if (!objects.some(x => x.grabbed)) {
        o.grabbed = true;
        o.partnerTip = bestIdx;
      }
    }
  }
}

function onResults(results) {
  // Mirror webcam onto canvas.
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(results.image, -W, 0, W, H);
  ctx.restore();

  // Dim the webcam slightly so overlays pop.
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 0, W, H);

  let leftHand = null, rightHand = null;
  if (results.multiHandLandmarks && results.multiHandedness) {
    for (let i = 0; i < results.multiHandLandmarks.length; i++) {
      // MediaPipe's handedness is reported for the un-mirrored image. We mirror
      // the display, so swap the labels to match the user's own perspective.
      const label = results.multiHandedness[i].label;
      const lm = results.multiHandLandmarks[i];
      if (label === 'Right') leftHand = lm;
      else if (label === 'Left') rightHand = lm;
    }
  }

  // Compute flexion from right index.
  latestFlexion = rightHand ? computeIndexFlexion(rightHand) : 0;
  flexionEl.textContent = latestFlexion.toFixed(2);

  // Draw natural hand skeletons (subdued).
  if (leftHand) drawHandSkeleton(leftHand, 'rgba(160,255,160,0.7)');
  if (rightHand) drawHandSkeleton(rightHand, 'rgba(120,180,255,0.7)');

  // 6th finger.
  latestSixthTip = null;
  if (leftHand) {
    const joints = computeSixthFinger(leftHand, latestFlexion);
    latestSixthTip = joints[joints.length - 1];
    drawSixthFinger(joints);
  }

  updateObjects(leftHand, latestSixthTip);

  // Show the active pinch partner so it's obvious which natural digit is
  // currently opposing the 6th finger.
  if (leftHand && latestSixthTip) {
    let bestIdx = 4, bestDist = Infinity;
    for (const idx of NAT_TIPS) {
      const p = toCanvas(leftHand[idx]);
      const d = dist(p, latestSixthTip);
      if (d < bestDist) { bestDist = d; bestIdx = idx; }
    }
    const partner = toCanvas(leftHand[bestIdx]);
    const close = bestDist < 240;
    if (close) {
      ctx.save();
      ctx.strokeStyle = bestDist < 120 ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.35)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(latestSixthTip.x, latestSixthTip.y);
      ctx.lineTo(partner.x, partner.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawObjects();
  drawPads();

  // Drum-pad triggers: edge-detect entry of every fingertip into a pad.
  if (latestSixthTip) checkPad(latestSixthTip, 'sixth');
  if (leftHand) {
    for (const idx of NAT_TIPS) checkPad(toCanvas(leftHand[idx]), 'L' + idx);
  }
  if (rightHand) {
    for (const idx of NAT_TIPS) checkPad(toCanvas(rightHand[idx]), 'R' + idx);
  }

  grabbedEl.textContent = objects.filter(o => o.grabbed).length;
}

let hands, camera;
async function start() {
  startBtn.disabled = true;
  statusEl.textContent = 'Loading model...';
  try {
    // AudioContext requires a user gesture; this click qualifies.
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
    } catch (_) { /* audio is optional */ }

    hands = new Hands({
      locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`,
    });
    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    hands.onResults(onResults);

    camera = new Camera(videoEl, {
      onFrame: async () => { await hands.send({ image: videoEl }); },
      width: 1280,
      height: 720,
    });
    await camera.start();
    statusEl.textContent = 'Tracking ' + (objects.length) + ' objects. Show both hands.';
  } catch (e) {
    statusEl.textContent = 'Error: ' + e.message;
    startBtn.disabled = false;
  }
}
startBtn.addEventListener('click', start);
