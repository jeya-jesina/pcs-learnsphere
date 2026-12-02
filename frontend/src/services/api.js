import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Accept: 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('pcs_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    if (status === 401) {
      const currentPath = window.location.pathname;
      localStorage.removeItem('pcs_token');
      localStorage.removeItem('pcs_user');
      if (
        currentPath !== '/login' &&
        !currentPath.startsWith('/register') &&
        currentPath !== '/forgot-password' &&
        !currentPath.startsWith('/verify/')
      ) {
        window.location.href = '/login';
      }
    } else if (status === 403 && error.response?.data?.subscription_expired) {
      const rawUser = localStorage.getItem('pcs_user');
      try {
        const parsed = rawUser ? JSON.parse(rawUser) : null;
        if (parsed?.role === 'vendor' && window.location.pathname !== '/vendor/subscription') {
          window.location.href = '/vendor/subscription';
        }
      } catch {
        // ignore JSON parse error
      }
    }
    return Promise.reject(error);
  }
);

export default api;
