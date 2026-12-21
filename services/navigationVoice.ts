import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo-modules-core";
import { API_BASE_URL } from "@/config";

// expo-speech / expo-audio are optional native modules: on dev clients built
// before they were added (or any JS-only context) the native side is absent
// and a static import would crash the whole bundle at module load. Probe them
// lazily — speech falls back to backend TTS audio when ExpoSpeech is missing.
type SpeechModule = typeof import("expo-speech");
const Speech = requireOptionalNativeModule<SpeechModule>("ExpoSpeech");
type AudioModule = typeof import("expo-audio");
const Audio = requireOptionalNativeModule<AudioModule>("ExpoAudio");

export type VoiceLanguage = "en" | "ru" | "hy" | "fr";
export type VoiceGender = "female" | "male";

export type VoiceSettings = {
  language: VoiceLanguage;
  gender: VoiceGender;
  muted: boolean;
};

const STORAGE_KEY = "vonix.navVoice.v1";

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: "en",
  gender: "female",
  muted: false,
};

export const VOICE_LANGUAGES: VoiceLanguage[] = ["en", "ru", "hy", "fr"];

const FEMALE_VOICE_HINTS = [
  "female", "woman", "zira", "samantha", "karen", "moira", "tessa",
  "fiona", "veena", "lekha", "milena", "lucie", "audrey",
];
const MALE_VOICE_HINTS = [
  "male", "daniel", "alex", "fred", "david", "aaron", "arthur",
  "gordon", "george", "rishi", "thomas", "paul",
];

let cachedSettings: VoiceSettings | null = null;

export async function loadVoiceSettings(): Promise<VoiceSettings> {
  if (cachedSettings) return cachedSettings;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
      cachedSettings = {
        language: VOICE_LANGUAGES.includes(parsed.language as VoiceLanguage)
          ? (parsed.language as VoiceLanguage)
          : "en",
        gender: parsed.gender === "male" ? "male" : "female",
        muted: parsed.muted === true,
      };
      return cachedSettings;
    }
  } catch {
    // fall through to defaults
  }
  cachedSettings = DEFAULT_VOICE_SETTINGS;
  return cachedSettings;
}

export async function saveVoiceSettings(
  settings: VoiceSettings,
): Promise<void> {
  cachedSettings = settings;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(
    () => undefined,
  );
}

async function pickVoice(
  language: VoiceLanguage,
  gender: VoiceGender,
): Promise<string | undefined> {
  if (!Speech) return undefined;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const candidates = voices.filter((voice) =>
      (voice.language ?? "").toLowerCase().startsWith(language),
    );
    if (candidates.length === 0) return undefined;
    const hints = gender === "female" ? FEMALE_VOICE_HINTS : MALE_VOICE_HINTS;
    const scored = candidates
      .map((voice) => {
        const name = (voice.name ?? "").toLowerCase();
        const identifier = (voice.identifier ?? "").toLowerCase();
        const quality = typeof voice.quality === "number" ? voice.quality : 0;
        const genderMatch = hints.some(
          (hint) => name.includes(hint) || identifier.includes(hint),
        )
          ? 2
          : 0;
        return { voice, score: genderMatch * 100 + quality };
      })
      .sort((a, b) => b.score - a.score);
    return scored[0]?.voice.identifier;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Localized phrase tables. `{distance}` is interpolated for maneuver cues;
// `{exit}` for roundabout exit numbers. `{place}` for lifecycle events.
// ---------------------------------------------------------------------------

type PhraseTable = Record<string, string>;

const STRINGS: Record<VoiceLanguage, PhraseTable> = {
  en: {
    turnLeft: "In {distance}, turn left",
    turnRight: "In {distance}, turn right",
    turnSlightLeft: "In {distance}, bear left",
    turnSlightRight: "In {distance}, bear right",
    turnSharpLeft: "In {distance}, make a sharp left",
    turnSharpRight: "In {distance}, make a sharp right",
    uturn: "In {distance}, make a U-turn",
    continueStraight: "Continue straight for {distance}",
    keepGoing: "Continue for {distance}",
    merge: "Merge in {distance}",
    fork: "Keep left at the fork in {distance}",
    onRamp: "Take the ramp in {distance}",
    offRamp: "Take the exit ramp in {distance}",
    endOfRoad: "At the end of the road in {distance}, turn {direction}",
    roundabout: "At the roundabout, take exit {exit} in {distance}",
    roundaboutNoExit: "At the roundabout in {distance}, take the correct exit",
    bridge: "Continue over the bridge for {distance}",
    orderAccepted: "Order accepted. Head to the pickup point",
    arrive: "You have arrived",
    arrivedPickup: "You have arrived at the pickup point",
    tripCompleted: "Trip completed. Well done",
    orderCompleted: "Order completed. Well done",
    newOrder: "New order received. Check your offers",
    orderCancelled: "The client cancelled the order",
    rerouted: "Route recalculated",
    offRoute: "Recalculating route",
  },
  ru: {
    turnLeft: "Через {distance} поверните налево",
    turnRight: "Через {distance} поверните направо",
    turnSlightLeft: "Через {distance} держитесь левее",
    turnSlightRight: "Через {distance} держитесь правее",
    turnSharpLeft: "Через {distance} резко поверните налево",
    turnSharpRight: "Через {distance} резко поверните направо",
    uturn: "Через {distance} развернитесь",
    continueStraight: "Продолжайте прямо {distance}",
    keepGoing: "Продолжайте движение {distance}",
    merge: "Перестройтесь через {distance}",
    fork: "Через {distance} на развилке держитесь левее",
    onRamp: "Через {distance} выезжайте на эстакаду",
    offRamp: "Через {distance} съезжайте с эстакады",
    endOfRoad: "Через {distance} в конце дороги поворот {direction}",
    roundabout: "На круговом движении через {distance} съезд номер {exit}",
    roundaboutNoExit: "На круговом движении через {distance} выберите нужный съезд",
    bridge: "Проезжайте мост ещё {distance}",
    orderAccepted: "Заказ принят. Направляйтесь к точке подачи",
    arrive: "Вы прибыли",
    arrivedPickup: "Вы прибыли к точке подачи",
    tripCompleted: "Поездка завершена. Хорошей работы",
    orderCompleted: "Заказ выполнен. Хорошей работы",
    newOrder: "Новый заказ. Проверьте предложения",
    orderCancelled: "Клиент отменил заказ",
    rerouted: "Маршрут пересчитан",
    offRoute: "Пересчитываем маршрут",
  },
  hy: {} as PhraseTable,
  fr: {
    turnLeft: "Dans {distance}, tournez à gauche",
    turnRight: "Dans {distance}, tournez à droite",
    turnSlightLeft: "Dans {distance}, serrez à gauche",
    turnSlightRight: "Dans {distance}, serrez à droite",
    turnSharpLeft: "Dans {distance}, tournez franchement à gauche",
    turnSharpRight: "Dans {distance}, tournez franchement à droite",
    uturn: "Dans {distance}, faites demi-tour",
    continueStraight: "Continuez tout droit pendant {distance}",
    keepGoing: "Continuez pendant {distance}",
    merge: "Insérez-vous dans {distance}",
    fork: "Dans {distance}, à la bifurcation, serrez à gauche",
    onRamp: "Prenez la bretelle dans {distance}",
    offRamp: "Prenez la sortie dans {distance}",
    endOfRoad: "Dans {distance}, au bout de la route, tournez {direction}",
    roundabout: "Au rond-point dans {distance}, prenez la sortie {exit}",
    roundaboutNoExit: "Au rond-point dans {distance}, prenez la bonne sortie",
    bridge: "Continuez sur le pont pendant {distance}",
    orderAccepted: "Commande acceptée. Rendez-vous au point de prise en charge",
    arrive: "Vous êtes arrivé",
    arrivedPickup: "Vous êtes arrivé au point de prise en charge",
    tripCompleted: "Course terminée. Bon travail",
    orderCompleted: "Commande terminée. Bon travail",
    newOrder: "Nouvelle commande reçue. Vérifiez vos offres",
    orderCancelled: "Le client a annulé la commande",
    rerouted: "Itinéraire recalculé",
    offRoute: "Recalcul de l'itinéraire",
  },
};

// Armenian TTS prompts fall back to the English table per-key until native
// hy strings are reviewed — every prompt stays speakable, nothing is garbled.
for (const key of Object.keys(STRINGS.en)) {
  STRINGS.hy[key] = STRINGS.hy[key] ?? STRINGS.en[key];
}

export type GuidanceKind = keyof typeof STRINGS.en;

export type ManeuverAnnouncement = GuidanceKind;

export type VoiceTestScenario =
  | "turn"
  | "roundabout"
  | "arrivedPickup"
  | "tripCompleted"
  | "newOrder"
  | "orderCancelled";

export const VOICE_TEST_SCENARIOS: {
  id: VoiceTestScenario;
  kind: GuidanceKind;
  distanceMeters: number;
  exit?: number;
}[] = [
  { id: "turn", kind: "turnRight", distanceMeters: 200 },
  { id: "roundabout", kind: "roundabout", distanceMeters: 150, exit: 2 },
  { id: "arrivedPickup", kind: "arrivedPickup", distanceMeters: 0 },
  { id: "tripCompleted", kind: "tripCompleted", distanceMeters: 0 },
  { id: "newOrder", kind: "newOrder", distanceMeters: 0 },
  { id: "orderCancelled", kind: "orderCancelled", distanceMeters: 0 },
];

function formatDistance(
  meters: number,
  language: VoiceLanguage,
): string {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(1).replace(".", ",");
    if (language === "ru") return `${km} км`;
    if (language === "fr") return `${km} km`;
    if (language === "hy") return `${km} km`;
    return `${km} km`;
  }
  const rounded = Math.max(50, Math.round(meters / 50) * 50);
  switch (language) {
    case "ru":
      return `${rounded} метров`;
    case "fr":
      return `${rounded} mètres`;
    case "hy":
      return `${rounded} meters`;
    default:
      return `${rounded} meters`;
  }
}

export async function speakGuidance(
  kind: GuidanceKind,
  distanceMeters = 0,
  options?: { exit?: number; direction?: string },
): Promise<void> {
  // Callers invoke this with `void` — it must never reject into an unhandled
  // promise rejection, which release builds report as a fatal JS exception.
  try {
    const settings = await loadVoiceSettings();
    if (settings.muted) return;
    const table = STRINGS[settings.language] ?? STRINGS.en;
    let text = table[kind] ?? STRINGS.en[kind] ?? kind;
    text = text
      .replace("{distance}", formatDistance(distanceMeters, settings.language))
      .replace("{exit}", String(options?.exit ?? 1))
      .replace("{direction}", options?.direction ?? "");
    await speakRaw(text, settings);
  } catch (cause) {
    console.warn("Navigation guidance speech is unavailable.", cause);
  }
}

/** Speak a phrase ignoring the mute flag — used by the in-settings tester. */
export async function speakTestPhrase(
  kind: GuidanceKind,
  distanceMeters = 0,
  options?: { exit?: number },
): Promise<void> {
  try {
    const settings = await loadVoiceSettings();
    const table = STRINGS[settings.language] ?? STRINGS.en;
    let text = table[kind] ?? STRINGS.en[kind] ?? kind;
    text = text
      .replace("{distance}", formatDistance(distanceMeters, settings.language))
      .replace("{exit}", String(options?.exit ?? 1));
    await speakRaw(text, settings);
  } catch (cause) {
    console.warn("Navigation test speech is unavailable.", cause);
  }
}

let audioModeConfigured = false;
async function ensureAudioMode(): Promise<void> {
  if (audioModeConfigured || !Audio) return;
  audioModeConfigured = true;
  try {
    // Play navigation speech even when the iPhone is on silent/mute.
    await Audio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: "duckOthers",
    });
  } catch {
    audioModeConfigured = false;
  }
}

let activeTtsPlayer: { remove: () => void } | null = null;

/** Fallback path: stream real synthesized speech from the backend TTS
 *  endpoint through expo-audio when ExpoSpeech is not linked. */
function speakViaBackendTts(
  text: string,
  settings: VoiceSettings,
): void {
  if (!Audio || !API_BASE_URL) return;
  const url =
    `${API_BASE_URL}/v1/navigation/tts?` +
    `text=${encodeURIComponent(text)}` +
    `&lang=${encodeURIComponent(settings.language)}` +
    `&gender=${encodeURIComponent(settings.gender)}`;
  try {
    try {
      activeTtsPlayer?.remove();
    } catch {
      // previous player already released
    }
    const player = Audio.createAudioPlayer({ uri: url });
    activeTtsPlayer = player;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        player.remove();
      } catch {
        // native object already released
      }
      if (activeTtsPlayer === player) activeTtsPlayer = null;
    };
    try {
      player.addListener("playbackStatusUpdate", (status) => {
        if (status.didJustFinish || status.error) cleanup();
      });
    } catch {
      // listener unsupported — timeout still releases the player
    }
    // Speech clips are short; 20s is a generous hard cap.
    setTimeout(cleanup, 20_000);
    player.play();
  } catch (cause) {
    console.warn("Backend TTS playback is unavailable.", cause);
  }
}

async function speakRaw(
  text: string,
  settings: VoiceSettings,
): Promise<void> {
  await ensureAudioMode();
  if (Speech) {
    const voice = await pickVoice(settings.language, settings.gender);
    try {
      await Speech.stop();
      await Speech.speak(text, {
        language: settings.language,
        ...(voice ? { voice } : {}),
        rate: 1.0,
        pitch: settings.gender === "female" ? 1.05 : 0.95,
      });
      return;
    } catch {
      // fall through to backend TTS audio
    }
  }
  speakViaBackendTts(text, settings);
}
