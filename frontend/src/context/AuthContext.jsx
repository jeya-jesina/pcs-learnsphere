import { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './authContextInstance';
import api from '../services/api';
import { resolveUserTimezone, setActiveTimezone } from '../utils/timezone';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('pcs_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('pcs_token')));

  const persistAuth = useCallback((token, userData) => {
    if (token) {
      localStorage.setItem('pcs_token', token);
    }
    if (userData) {
      localStorage.setItem('pcs_user', JSON.stringify(userData));
      setUser(userData);
      setActiveTimezone(resolveUserTimezone(userData));
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const token = localStorage.getItem('pcs_token');
    if (!token) {
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me');
      localStorage.setItem('pcs_user', JSON.stringify(data.user));
      setUser(data.user);
      setActiveTimezone(resolveUserTimezone(data.user));
      setUnreadNotifications(data.unread_notifications || 0);
      return data;
    } catch {
      localStorage.removeItem('pcs_token');
      localStorage.removeItem('pcs_user');
      setUser(null);
      setActiveTimezone(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('pcs_token');
    if (!token) return undefined;
    let active = true;
    api
      .get('/auth/me')
      .then(({ data }) => {
        if (!active) return;
        localStorage.setItem('pcs_user', JSON.stringify(data.user));
        setUser(data.user);
        setActiveTimezone(resolveUserTimezone(data.user));
        setUnreadNotifications(data.unread_notifications || 0);
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem('pcs_token');
        localStorage.removeItem('pcs_user');
        setUser(null);
        setActiveTimezone(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = async (credentials) => {
    const { data } = await api.post('/auth/login', credentials);
    persistAuth(data.token, data.user);
    return data;
  };

  const adminLogin = async (credentials) => {
    const { data } = await api.post('/auth/admin-login', credentials);
    persistAuth(data.token, data.user);
    return data;
  };

  const registerOrganization = async (payload) => {
    const { data } = await api.post('/auth/register-organization', payload);
    if (data.token && data.user) {
      persistAuth(data.token, data.user);
    }
    return data;
  };

  const setupFirstPassword = async (payload) => {
    const { data } = await api.post('/auth/setup-first-password', payload);
    if (data.user) {
      persistAuth(null, data.user);
    }
    return data;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Ignore network errors on logout
    } finally {
      localStorage.removeItem('pcs_token');
      localStorage.removeItem('pcs_user');
      setUser(null);
      setActiveTimezone(null);
      setUnreadNotifications(0);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        unreadNotifications,
        setUnreadNotifications,
        login,
        adminLogin,
        registerOrganization,
        setupFirstPassword,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
