export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const unauthorized = () =>
  new ApiError(401, "UNAUTHORIZED", "Authentication is required.");

export const accountDeactivatedError = () =>
  new ApiError(
    403,
    "ACCOUNT_DEACTIVATED",
    "This account was deactivated. Reactivate it to continue.",
    { canReactivate: true },
  );
