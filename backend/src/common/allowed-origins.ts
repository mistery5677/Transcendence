// Browser origins allowed to talk to the backend, shared by HTTP CORS and the
// WebSocket gateways. Defaults cover the WAF (https://localhost:8443) and the
// Vite dev server; set FRONTEND_ORIGINS (comma separated) to change them.
export const ALLOWED_ORIGINS = (
  process.env.FRONTEND_ORIGINS || 'https://localhost:8443,http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Requests without an Origin header come from non-browser clients, which
// cannot be used for cross-site attacks, so only foreign browser origins are
// refused.
export function isAllowedOrigin(origin: string | undefined): boolean {
  return origin === undefined || ALLOWED_ORIGINS.includes(origin);
}

// Every gateway shares one Socket.IO server, so they all get the same options.
// `cors` only covers HTTP long-polling; the frontend connects over WebSocket,
// where browsers do not enforce CORS, so the handshake's Origin is checked in
// allowRequest as well.
export const GATEWAY_OPTIONS = {
  cors: { origin: ALLOWED_ORIGINS, credentials: true },
  allowRequest: (
    req: { headers: { origin?: string } },
    callback: (err: string | null | undefined, success: boolean) => void,
  ) => callback(null, isAllowedOrigin(req.headers.origin)),
};
