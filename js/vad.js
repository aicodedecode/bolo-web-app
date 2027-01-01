/* Bolo v1.2.7: speech-end detection with zero downloads.
 * Adaptive energy VAD: noise-floor tracking, hysteresis and a hangover window,
 * fed straight from the waveform analyser that already runs during recording.
 * It replaces the fixed 15-second silence hint with a pause hint that fires the
 * moment speech actually stops, and (opt-in in Settings) an auto-save after a
 * long pause. No model file is fetched, so it works fully offline.
 */

export function createVad({
  startRatio = 6.0,   // rms/noise-floor above which speech may begin
  stopRatio = 3.0,    // rms/noise-floor below which speech has ended
  hangoverMs = 700,   // quiet time before a speech end is declared
  minSpeechMs = 300,  // shorter than this, sound never counts as speech
  floorClamp = [0.0008, 0.08]
} = {}) {
  let floor = 0.004;
  let speaking = false;
  let speechMs = 0;   // loud time in the current episode
  let quietMs = 0;
  let speechSeen = false;
  let sinceEndMs = 0; // ms since the last declared speech end (or since start)

  function feed(rms, dtMs = 16.7) {
    if (!(dtMs > 0) || dtMs > 500) dtMs = 16.7;
    sinceEndMs += dtMs;
    if (rms < floor) {
      floor = rms; // drop to the real noise floor fast
    } else if (!speaking) {
      floor += (rms - floor) * Math.min(1, dtMs / 6000); // rise slowly
    }
    if (floor < floorClamp[0]) floor = floorClamp[0];
    if (floor > floorClamp[1]) floor = floorClamp[1];
    const ratio = rms / Math.max(floor, 1e-5);

    if (speaking) {
      if (ratio >= stopRatio) { quietMs = 0; speechMs += dtMs; }
      else {
        quietMs += dtMs;
        if (quietMs >= hangoverMs) {
          speaking = false;
          if (speechMs >= minSpeechMs) { speechSeen = true; sinceEndMs = 0; }
          speechMs = 0; quietMs = 0;
        }
      }
    } else if (ratio >= startRatio) {
      speechMs += dtMs;
      quietMs = 0;
      if (speechMs >= 120) speaking = true;
    } else {
      speechMs = Math.max(0, speechMs - dtMs * 0.5); // blips decay, no latch
    }
  }

  return {
    feed,
    speaking: () => speaking,
    speechSeen: () => speechSeen,
    silenceMs: () => sinceEndMs
  };
}
