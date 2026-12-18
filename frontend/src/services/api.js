import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api';
const GET_CACHE_TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 100;
const SKIP_CACHE_PREFIXES = ['/auth/me', '/notifications', '/global-search'];

const getCache = new Map();
const inFlightGets = new Map();

export function clearApiCache() {
  getCache.clear();
}

function stableParamsString(params) {
  if (!params || typeof params !== 'object') return '';
  const entries = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined)
    .map((k) => `${k}=${JSON.stringify(params[k])}`);
  return entries.join('&');
}

function buildCacheKey(url, config) {
  const token = localStorage.getItem('pcs_token') || '';
  const tokenScope = token.slice(-12);
  const paramsKey = stableParamsString(config?.params);
  return `${tokenScope}:${url}?${paramsKey}`;
}

function shouldCacheGet(url, config) {
  if (config?.cache === false) return false;
  if (config?.responseType && config.responseType !== 'json') return false;
  const cleanUrl = String(url || '');
  return !SKIP_CACHE_PREFIXES.some((prefix) => cleanUrl.startsWith(prefix));
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Accept: 'application/json',
  },
});

const rawGet = api.get.bind(api);

api.get = (url, config = {}) => {
  if (!shouldCacheGet(url, config)) {
    return rawGet(url, config);
  }

  const key = buildCacheKey(url, config);
  const cached = getCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve({ ...cached.response });
  }
  if (cached) {
    getCache.delete(key);
  }

  const existingPromise = inFlightGets.get(key);
  if (existingPromise) {
    return existingPromise.then((res) => ({ ...res }));
  }

  const requestPromise = rawGet(url, config)
    .then((response) => {
      if (getCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = getCache.keys().next().value;
        if (oldestKey !== undefined) {
          getCache.delete(oldestKey);
        }
      }
      getCache.set(key, {
        response,
        expiresAt: Date.now() + GET_CACHE_TTL_MS,
      });
      return response;
    })
    .finally(() => {
      inFlightGets.delete(key);
    });

  inFlightGets.set(key, requestPromise);
  return requestPromise;
};

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('pcs_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const method = response.config?.method?.toLowerCase();
    if (method && method !== 'get') {
      clearApiCache();
    }
    return response;
  },
  (error) => {
    const status = error.response?.status;
    if (status === 401) {
      clearApiCache();
      const currentPath = window.location.pathname;
      localStorage.removeItem('pcs_token');
      localStorage.removeItem('pcs_user');
      if (
        currentPath !== '/login' &&
        currentPath !== '/admin/login' &&
        !currentPath.startsWith('/register') &&
        currentPath !== '/forgot-password' &&
        !currentPath.startsWith('/verify/')
      ) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
