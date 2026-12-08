const DISPATCH_ADMIN_PATH =
  /^\/(?:api\/)?(?:v1\/)?dispatch\/admin(?:\/|$)/;
const DISPATCH_ADMIN_REPORT_PATH =
  /^\/(?:api\/)?(?:v1\/)?dispatch\/state-duty\/monthly(?:\/|$)/;

export function isDispatchAdminPath(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return (
    DISPATCH_ADMIN_PATH.test(path) ||
    DISPATCH_ADMIN_REPORT_PATH.test(path)
  );
}
