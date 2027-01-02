import { type ReactNode, useEffect, useMemo, useState } from 'react';
import type { HubConfig } from './api';
import type { Human } from './human-dm';
import HumanAvatar from './HumanAvatar';
import { fetchAuthMe, subscribeUserAvatarChanges } from './user-admin-api';

/** Use the signed-in human, never a node alias or the account switcher's list of saved profiles. */
export default function CurrentAccountAvatar({ cfg, size, children }: {
  cfg: HubConfig; size: number; children: ReactNode;
}) {
  const { serverUrl, token, profileId, username } = cfg;
  const account = useMemo(() => ({ serverUrl, token, profileId, username }), [serverUrl, token, profileId, username]);
  const [loaded, setLoaded] = useState<{ account: typeof account; person: Human } | null>(null);
  useEffect(() => {
    let request = 0;
    const refresh = () => {
      const id = ++request;
      void fetchAuthMe(account).then(({ user }) => {
        if (id !== request) return;
        setLoaded(user?.user_id ? { account, person: {
          user_id: user.user_id, username: user.username || account.username || '',
          display_name: user.display_name, avatar_url: user.avatar_url,
        } } : null);
      }).catch(() => { if (id === request) setLoaded(null); });
    };
    const unsubscribe = subscribeUserAvatarChanges(account, refresh);
    refresh();
    return () => { request++; unsubscribe(); };
  }, [account]);

  // Clear the previous account's pixels on the very first render, before effects run.
  if (loaded?.account !== account) return <>{children}</>;
  return <HumanAvatar person={loaded.person} hubUrl={serverUrl} token={token} size={size} fixedSize
    testID="current-account-avatar" />;
}
