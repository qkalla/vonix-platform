export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  configuredOrigins: readonly string[],
  environment: string,
): boolean {
  // Native clients may omit Origin; the socket still requires JWT authentication.
  if (!origin) return true;
  if (configuredOrigins.includes(origin)) return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
  const isLoopback =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "[::1]";

  if (parsed.protocol === "capacitor:" || parsed.protocol === "ionic:") {
    return (
      isLoopback &&
      parsed.host === parsed.hostname &&
      !parsed.pathname &&
      parsed.href === origin
    );
  }

  if (parsed.protocol !== "http:" || parsed.pathname !== "/") return false;
  if (isLoopback) return true;

  const octets = parsed.hostname.split(".").map(Number);
  if (
    (environment !== "development" && environment !== "test") ||
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  const first = octets[0] ?? -1;
  const second = octets[1] ?? -1;
  const isPrivateIpv4 =
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
  return isPrivateIpv4 && parsed.origin === origin;
}
