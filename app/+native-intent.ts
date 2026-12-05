/**
 * Intercept incoming native deep links before Expo Router resolves them.
 * Firebase Phone Auth opens a reCAPTCHA/Safari flow that redirects back via
 * `app-<id>-ios-...://firebaseauth/link...` (or `.../recaptcha/...`). The
 * Firebase iOS SDK consumes that callback natively; if we let Expo Router
 * navigate, it renders the "+not-found" screen. Returning null swallows the
 * URL so the user stays on the auth screen.
 */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string | null {
  const lower = path.toLowerCase();
  if (lower.includes("firebaseauth") || lower.includes("recaptcha")) {
    return null;
  }
  return path;
}
