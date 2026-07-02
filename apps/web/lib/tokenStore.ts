// Access token lives in memory only (never localStorage) to limit XSS exposure.
// The refresh token is an httpOnly cookie the JS cannot read. On a fresh page
// load the access token is re-minted from the refresh cookie via /auth/refresh.

let accessToken: string | null = null;

export const tokenStore = {
  get(): string | null {
    return accessToken;
  },
  set(token: string | null): void {
    accessToken = token;
  },
  clear(): void {
    accessToken = null;
  },
};
