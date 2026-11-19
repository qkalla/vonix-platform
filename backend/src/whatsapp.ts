import createBaileysSocket, {
  useMultiFileAuthState as loadBaileysAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

export type WhatsAppAppSource = "business" | "vonix";
export type WhatsAppProviderName = "greenapi" | "baileys" | "meta";

export type WhatsAppProviderFailure =
  | { provider: "greenapi"; code: "not_configured" | "network_error" }
  | { provider: "greenapi"; code: "http_error"; status: number }
  | { provider: "baileys"; code: "unavailable" }
  | { provider: "meta"; code: "not_configured" | "network_error" }
  | { provider: "meta"; code: "http_error"; status: number };

export class WhatsAppDeliveryError extends ApiError {
  constructor(
    public readonly providerFailures: readonly WhatsAppProviderFailure[],
  ) {
    super(
      503,
      "WHATSAPP_DELIVERY_UNAVAILABLE",
      "WhatsApp verification is temporarily unavailable. Try again later.",
    );
  }
}

class MetaWhatsAppError extends Error {
  constructor(
    public readonly code: "not_configured" | "network_error" | "http_error",
    public readonly status?: number,
  ) {
    super("Meta WhatsApp Cloud API delivery failed.");
  }
}

class GreenApiWhatsAppError extends Error {
  constructor(
    public readonly code: "not_configured" | "network_error" | "http_error",
    public readonly status?: number,
  ) {
    super("GREEN-API WhatsApp delivery failed.");
  }
}

type GreenApiConfig = Pick<
  typeof env,
  "GREEN_API_URL" | "GREEN_API_ID_INSTANCE" | "GREEN_API_TOKEN_INSTANCE"
>;

export async function sendGreenApiWhatsAppMessage(
  phoneNumber: string,
  code: string,
  config: GreenApiConfig = env,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const { GREEN_API_ID_INSTANCE: instanceId, GREEN_API_TOKEN_INSTANCE: token } =
    config;
  if (!instanceId || !token) {
    throw new GreenApiWhatsAppError("not_configured");
  }

  const endpoint = new URL(
    `/waInstance${encodeURIComponent(instanceId)}/sendMessage/${encodeURIComponent(token)}`,
    config.GREEN_API_URL,
  );
  const formattedPhoneNumber = phoneNumber.replace(/^\+/u, "");
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chatId: `${formattedPhoneNumber}@c.us`,
        message: `[Vonix] Your verification code is: ${code}. Valid for 5 minutes. Do not share this code.`,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new GreenApiWhatsAppError("network_error");
  }

  if (!response.ok) {
    throw new GreenApiWhatsAppError("http_error", response.status);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new GreenApiWhatsAppError("http_error", 502);
  }
  if (
    typeof result !== "object" ||
    result === null ||
    !("idMessage" in result) ||
    typeof result.idMessage !== "string" ||
    result.idMessage.length === 0
  ) {
    throw new GreenApiWhatsAppError("http_error", 502);
  }
}

type WhatsAppMetaConfig = Pick<
  typeof env,
  | "WHATSAPP_META_ACCESS_TOKEN"
  | "WHATSAPP_META_PHONE_NUMBER_ID"
  | "WHATSAPP_META_GRAPH_API_VERSION"
  | "WHATSAPP_META_BUSINESS_TEMPLATE"
  | "WHATSAPP_META_VONIX_TEMPLATE"
>;

export async function sendMetaWhatsAppTemplate(
  phoneNumber: string,
  appSource: WhatsAppAppSource,
  code: string,
  config: WhatsAppMetaConfig = env,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const { WHATSAPP_META_ACCESS_TOKEN: accessToken, WHATSAPP_META_PHONE_NUMBER_ID: phoneNumberId } = config;
  if (!accessToken || !phoneNumberId) {
    throw new MetaWhatsAppError("not_configured");
  }

  const templateName =
    appSource === "business"
      ? config.WHATSAPP_META_BUSINESS_TEMPLATE
      : config.WHATSAPP_META_VONIX_TEMPLATE;
  const endpoint = new URL(
    `/${config.WHATSAPP_META_GRAPH_API_VERSION}/${phoneNumberId}/messages`,
    "https://graph.facebook.com",
  );
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phoneNumber.slice(1),
        type: "template",
        template: {
          name: templateName,
          language: { code: "en" },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: code },
              ],
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new MetaWhatsAppError("network_error");
  }

  if (!response.ok) {
    throw new MetaWhatsAppError("http_error", response.status);
  }
}

export async function sendWithWhatsAppFallback(input: {
  baileysEnabled: boolean;
  metaConfigured: boolean;
  sendBaileys: () => Promise<void>;
  sendMeta: () => Promise<void>;
}): Promise<WhatsAppProviderName> {
  const providerFailures: WhatsAppProviderFailure[] = [];

  if (input.baileysEnabled) {
    try {
      await input.sendBaileys();
      return "baileys";
    } catch {
      providerFailures.push({ provider: "baileys", code: "unavailable" });
    }
  }

  if (!input.metaConfigured) {
    providerFailures.push({ provider: "meta", code: "not_configured" });
    throw new WhatsAppDeliveryError(providerFailures);
  }

  try {
    await input.sendMeta();
    return "meta";
  } catch (error) {
    if (error instanceof MetaWhatsAppError) {
      if (error.code === "http_error") {
        providerFailures.push({
          provider: "meta",
          code: "http_error",
          status: error.status ?? 502,
        });
      } else {
        providerFailures.push({ provider: "meta", code: error.code });
      }
    } else {
      providerFailures.push({ provider: "meta", code: "network_error" });
    }
  }

  throw new WhatsAppDeliveryError(providerFailures);
}

type BaileysConnection = {
  socket: WASocket;
  ready: Promise<WASocket>;
  connected: boolean;
};

let baileysConnection: BaileysConnection | undefined;
let baileysConnectionPromise: Promise<BaileysConnection> | undefined;

async function withBaileysTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Baileys connection timed out.")),
          5_000,
        );
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function createBaileysConnection(): Promise<BaileysConnection> {
  const authDirectory = resolve(env.WHATSAPP_BAILEYS_AUTH_DIR);
  await mkdir(authDirectory, { recursive: true, mode: 0o700 });
  const { state, saveCreds } = await loadBaileysAuthState(authDirectory);
  const socket = createBaileysSocket({
    auth: state,
    browser: ["Vonix", "Chrome", "1.0.0"],
    printQRInTerminal: false,
    syncFullHistory: false,
  });

  socket.ev.on("creds.update", () => {
    void saveCreds().catch(() => {
      console.error("Could not persist the Baileys WhatsApp session.");
    });
  });

  const connection: BaileysConnection = {
    socket,
    ready: Promise.resolve(socket),
    connected: false,
  };
  let resolveReady!: (connectedSocket: WASocket) => void;
  let rejectReady!: (error: Error) => void;
  connection.ready = new Promise<WASocket>((resolvePromise, rejectPromise) => {
    resolveReady = resolvePromise;
    rejectReady = rejectPromise;
  });
  socket.ev.on("connection.update", (update) => {
    if (update.qr && env.WHATSAPP_BAILEYS_PRINT_QR) {
      console.info("Scan this development-only QR with the Vonix WhatsApp device:");
      qrcode.generate(update.qr, { small: true });
    }
    if (update.connection === "open") {
      connection.connected = true;
      resolveReady(socket);
    } else if (update.connection === "close") {
      connection.connected = false;
      const error = new Error("The Baileys WhatsApp session disconnected.");
      rejectReady(error);
      if (baileysConnection === connection) {
        baileysConnection = undefined;
      }
      baileysConnectionPromise = undefined;
    }
  });
  return connection;
}

async function getConnectedBaileysSocket(): Promise<WASocket> {
  if (!env.WHATSAPP_BAILEYS_ENABLED) {
    throw new Error("Baileys provider is disabled.");
  }
  if (baileysConnection?.connected) {
    return baileysConnection.socket;
  }
  if (!baileysConnectionPromise) {
    const pendingConnection = createBaileysConnection();
    baileysConnectionPromise = pendingConnection;
    void pendingConnection.then(
      (connection) => {
        baileysConnection = connection;
      },
      () => {
        if (baileysConnectionPromise === pendingConnection) {
          baileysConnectionPromise = undefined;
        }
      },
    );
  }
  const connectionPromise = baileysConnectionPromise;
  const connection = await withBaileysTimeout(connectionPromise);
  return withBaileysTimeout(connection.ready);
}

export async function sendWhatsAppMessage(
  phoneNumber: string,
  appSource: WhatsAppAppSource,
  code: string,
): Promise<WhatsAppProviderName> {
  const providerFailures: WhatsAppProviderFailure[] = [];
  const greenApiConfigured = Boolean(
    env.GREEN_API_ID_INSTANCE && env.GREEN_API_TOKEN_INSTANCE,
  );
  if (greenApiConfigured) {
    try {
      await sendGreenApiWhatsAppMessage(phoneNumber, code);
      return "greenapi";
    } catch (error) {
      if (error instanceof GreenApiWhatsAppError) {
        providerFailures.push(
          error.code === "http_error"
            ? {
                provider: "greenapi",
                code: "http_error",
                status: error.status ?? 502,
              }
            : { provider: "greenapi", code: error.code },
        );
      } else {
        providerFailures.push({ provider: "greenapi", code: "network_error" });
      }
    }
  }

  try {
    return await sendWithWhatsAppFallback({
      baileysEnabled: env.WHATSAPP_BAILEYS_ENABLED,
      metaConfigured: Boolean(
        env.WHATSAPP_META_ACCESS_TOKEN && env.WHATSAPP_META_PHONE_NUMBER_ID,
      ),
      sendBaileys: async () => {
        const socket = await getConnectedBaileysSocket();
        const jid = `${phoneNumber.slice(1)}@s.whatsapp.net`;
        await socket.sendMessage(jid, {
          text: `[${appSource === "business" ? "Vonix Business" : "Vonix"}] Your verification code is: ${code}. Valid for 5 minutes. Do not share this code.`,
        });
      },
      sendMeta: () =>
        sendMetaWhatsAppTemplate(phoneNumber, appSource, code),
    });
  } catch (error) {
    if (error instanceof WhatsAppDeliveryError && providerFailures.length > 0) {
      throw new WhatsAppDeliveryError([
        ...providerFailures,
        ...error.providerFailures,
      ]);
    }
    throw error;
  }
}

export async function closeWhatsAppProvider(): Promise<void> {
  const connection = baileysConnection;
  baileysConnection = undefined;
  baileysConnectionPromise = undefined;
  if (connection) {
    connection.socket.end(undefined);
  }
}
