export interface RecoveryTokens {
  accessToken: string;
  refreshToken: string;
}

/** Origin of the current page, which is already on the auth redirect allow list. */
export function passwordResetRedirect(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    return new URL(href).origin;
  } catch {
    return undefined;
  }
}

/**
 * Tokens from a Supabase recovery link. The hash is
 * `#access_token=...&refresh_token=...&type=recovery`.
 */
export function recoveryTokensFromUrl(href: string | undefined): RecoveryTokens | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  if (hash.get('type') !== 'recovery') return null;
  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

export function currentPageHref(): string | undefined {
  if (typeof window === 'undefined' || !window.location?.href) return undefined;
  return window.location.href;
}

export function clearAuthHash(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const next = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', next);
}
