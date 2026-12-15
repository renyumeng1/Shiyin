import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ContractError,
  DesktopApi,
  Session,
  Song,
  normalizeContractError,
} from '../api/contract';

const SIGNED_OUT_SESSION: Session = {
  state: 'signedOut',
  sessionId: null,
  displayName: null,
  avatarUrl: null,
};

export function useSessionManager(api: DesktopApi) {
  const [session, setSession] = useState<Session>(SIGNED_OUT_SESSION);
  const [initializing, setInitializing] = useState(true);
  const [sessionError, setSessionError] = useState<ContractError | null>(null);
  const [songCache, setSongCache] = useState<Map<string, Song>>(() => new Map());

  const sessionGenRef = useRef(0);
  const currentSessionIdRef = useRef<string | null>(null);

  const applySession = useCallback((next: Session) => {
    const prevId = currentSessionIdRef.current;
    const nextId = next.state === 'signedIn' ? next.sessionId : null;
    currentSessionIdRef.current = nextId;
    setSession(next);
    setSessionError(null);

    // Revoke old session song metadata cache when signing out or switching accounts.
    if (prevId !== nextId) {
      setSongCache(new Map());
    }
  }, []);

  const refreshSession = useCallback(async () => {
    sessionGenRef.current += 1;
    const gen = sessionGenRef.current;
    try {
      const result = await api.sessionGet();
      if (sessionGenRef.current !== gen) {
        return;
      }
      applySession(result);
    } catch (rawError) {
      if (sessionGenRef.current !== gen) {
        return;
      }
      const err = normalizeContractError(rawError);
      setSessionError(err);
      applySession(SIGNED_OUT_SESSION);
    } finally {
      if (sessionGenRef.current === gen) {
        setInitializing(false);
      }
    }
  }, [api, applySession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const signOut = useCallback(async () => {
    sessionGenRef.current += 1;
    const gen = sessionGenRef.current;
    try {
      const result = await api.logout();
      if (sessionGenRef.current !== gen) {
        return;
      }
      applySession(result);
    } catch (rawError) {
      if (sessionGenRef.current !== gen) {
        return;
      }
      setSessionError(normalizeContractError(rawError));
      applySession(SIGNED_OUT_SESSION);
    }
  }, [api, applySession]);

  const handleAuthExpired = useCallback(
    (err: ContractError) => {
      sessionGenRef.current += 1;
      setSessionError(err);
      applySession(SIGNED_OUT_SESSION);
    },
    [applySession]
  );

  const rememberSongs = useCallback((songs: Song[]) => {
    if (songs.length === 0 || !currentSessionIdRef.current) {
      return;
    }
    setSongCache((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const song of songs) {
        const existing = next.get(song.mid);
        if (
          !existing ||
          existing.coverUrl !== song.coverUrl ||
          existing.albumMid !== song.albumMid ||
          existing.title !== song.title
        ) {
          next.set(song.mid, song);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  return {
    session,
    sessionId: session.state === 'signedIn' ? session.sessionId : null,
    initializing,
    sessionError,
    songCache,
    applySession,
    refreshSession,
    signOut,
    handleAuthExpired,
    rememberSongs,
  };
}
