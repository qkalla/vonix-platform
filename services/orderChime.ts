import { createAudioPlayer } from "expo-audio";

// Bundled Vonix signature order chime. A FRESH native player is created for
// every playback — reusing a released AudioPlayer shared object is what
// produced `NotFoundException: Unable to find the native shared object`.
const ORDER_CHIME = require("@/assets/audio/restaurant-order-chime.wav");

let chimePlaying = false;

/**
 * Play the signature Vonix new-order chime. Safe to call from any context:
 * never throws, never triggers LogBox — failures degrade silently to the
 * caller's haptic/TTS fallback.
 */
export function playVonixOrderChime(): void {
  if (chimePlaying) return;
  chimePlaying = true;
  const finish = () => {
    chimePlaying = false;
  };
  try {
    const player = createAudioPlayer(ORDER_CHIME);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        player.remove();
      } catch {
        // native object already released — nothing to clean up
      }
      finish();
    };
    try {
      player.addListener("playbackStatusUpdate", (status) => {
        if (status.didJustFinish) cleanup();
      });
    } catch {
      // listener unsupported on this runtime — timeout still releases it
    }
    // Hard cap so a stuck native player can never wedge future chimes.
    setTimeout(cleanup, 5_000);
    player.play();
  } catch (cause) {
    console.warn("Vonix order chime is unavailable on this device.", cause);
    finish();
  }
}
