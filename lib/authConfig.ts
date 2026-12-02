// Which ways of signing in to the dashboard are switched on. Read from the
// environment, so the middleware (Edge runtime, no database) can decide.
//
// The move from the shared password to LINE Login is done in two steps, so
// nobody is locked out halfway:
//   1. Set LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET and
//      SESSION_SECRET. Staff sign in with LINE and wait for approval; the
//      shared account (Basic Auth) still works, and can approve them.
//   2. Once every member of staff and at least one admin is approved, set
//      DASHBOARD_BASIC_AUTH=off. Only LINE Login is left.

export function lineLoginEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.LINE_LOGIN_CHANNEL_ID && env.LINE_LOGIN_CHANNEL_SECRET && env.SESSION_SECRET);
}

export function basicAuthEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.DASHBOARD_BASIC_AUTH !== "off" && Boolean(env.DASHBOARD_USER && env.DASHBOARD_PASSWORD);
}

// The shared Basic Auth account, as it appears in the audit log.
export const SHARED_ACCOUNT_NAME = "บัญชีกลาง (รหัสร่วม)";
