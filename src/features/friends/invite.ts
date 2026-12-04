/** Only accept the app's login format when carrying an invite through account setup. */
export function friendInvite(params: URLSearchParams): string | null {
  const invite = params.get('invite')?.trim().toLowerCase();
  return invite && /^[a-z0-9._-]{3,32}$/.test(invite) ? invite : null;
}

export function friendsUrl(invite: string): string {
  return `/friends?${new URLSearchParams({ invite })}`;
}
