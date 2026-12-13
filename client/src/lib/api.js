import axios from 'axios';

const BASE_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000';
const ACCESS_KEY = 'cv_access';
const REFRESH_KEY = 'cv_refresh';

// Tokens live in localStorage so a page refresh keeps you logged in.
// (Trade-off to know about: JavaScript on the page can read localStorage, so an XSS bug could steal them.)
export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(access, refresh) {
    localStorage.setItem(ACCESS_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

// AuthContext registers a function here so this file can tell the app "you are logged out now".
let onAuthFailure = () => {};
export const setAuthFailureHandler = (fn) => {
  onAuthFailure = fn;
};

export const api = axios.create({ baseURL: BASE_URL });
const bare = axios.create({ baseURL: BASE_URL }); // no interceptors: used only for refreshing

api.interceptors.request.use((config) => {
  const token = tokens.access;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Several requests can hit "token expired" at the same moment. They all wait on ONE shared refresh,
// because each refresh token works only once (the server rotates them).
let refreshing = null;

function refreshTokens() {
  if (!refreshing) {
    refreshing = bare
      .post('/api/auth/refresh', { refreshToken: tokens.refresh })
      .then(({ data }) => {
        tokens.set(data.accessToken, data.refreshToken);
        return data.accessToken;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { response, config } = error;
    const code = response && response.data && response.data.code;

    if (response && response.status === 401 && code === 'TOKEN_EXPIRED' && !config._retried && tokens.refresh) {
      config._retried = true;
      try {
        const newAccess = await refreshTokens();
        config.headers.Authorization = `Bearer ${newAccess}`;
        return api(config); // repeat the original request with the new token
      } catch (refreshError) {
        // Only a rejected refresh token means "logged out". A network blip should not sign you out.
        if (refreshError.response && refreshError.response.status === 401) {
          tokens.clear();
          onAuthFailure();
        }
        return Promise.reject(error);
      }
    }

    if (response && response.status === 401 && code === 'TOKEN_INVALID') {
      tokens.clear();
      onAuthFailure();
    }
    return Promise.reject(error);
  }
);

// Turns an axios error into a sentence a person can read.
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err && err.response && err.response.data && err.response.data.message) return err.response.data.message;
  if (err && err.request) return 'Cannot reach the server. Check your connection and try again.';
  return fallback;
}