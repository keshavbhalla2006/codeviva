import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokens, setAuthFailureHandler } from '../lib/api.js';

const AuthContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}

export const homeFor = (user) => (user.role === 'instructor' ? '/instructor' : '/student');

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // true while we check whether a saved login is still valid

  // If the API layer discovers we are logged out (refresh token rejected), drop the user.
  useEffect(() => {
    setAuthFailureHandler(() => setUser(null));
  }, []);

  // On page load: if we have a saved token, ask the server who we are.
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      if (!tokens.access) {
        setLoading(false);
        return;
      }
      try {
        const { data } = await api.get('/api/auth/me');
        if (!cancelled) setUser(data.user);
      } catch {
        // the API layer already cleared bad tokens
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/api/auth/login', { email, password });
    tokens.set(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (fields) => {
    const { data } = await api.post('/api/auth/register', fields);
    tokens.set(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    const refreshToken = tokens.refresh;
    tokens.clear();
    setUser(null);
    if (refreshToken) api.post('/api/auth/logout', { refreshToken }).catch(() => {});
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}