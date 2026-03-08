import { create } from 'zustand';
import { User, AppConfig } from '../types';
import api from '../services/api';
import { connectSocket, disconnectSocket } from '../services/socket';

interface AuthState {
  user: User | null;
  token: string | null;
  config: AppConfig | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  loadFromStorage: () => Promise<void>;
  fetchConfig: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  config: null,
  isLoading: true,

  login: async (username, password) => {
    const { data } = await api.post('/auth/login', { username, password });
    sessionStorage.setItem('token', data.token);
    sessionStorage.setItem('user', JSON.stringify(data.user));
    set({ user: data.user, token: data.token });
    connectSocket(data.token);
    await get().fetchConfig();
  },

  logout: () => {
    // Fire-and-forget logout audit log
    api.post('/auth/logout').catch(() => {});
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    disconnectSocket();
    set({ user: null, token: null });
  },

  loadFromStorage: async () => {
    const token = sessionStorage.getItem('token');
    const userStr = sessionStorage.getItem('user');
    if (token && userStr) {
      const user = JSON.parse(userStr);
      set({ user, token });
      connectSocket(token);
      await get().fetchConfig();
      set({ isLoading: false });
    } else {
      set({ isLoading: false });
    }
  },

  fetchConfig: async () => {
    try {
      const { data } = await api.get('/config');
      set({ config: data });
    } catch {
      // Non-critical
    }
  },
}));
