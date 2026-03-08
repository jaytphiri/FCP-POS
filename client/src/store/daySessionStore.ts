import { create } from 'zustand';
import api from '../services/api';

interface DaySession {
  id: string;
  branchId: string;
  businessDate: string;
  status: string;
  openFloat: number;
  openedAt: string;
  closedAt: string | null;
  opener: { fullName: string };
  shifts: ShiftInfo[];
}

interface ShiftInfo {
  id: string;
  userId: string;
  openFloat: number;
  closeFloat: number | null;
  startedAt: string;
  endedAt: string | null;
  status: string;
  user: { fullName: string; username: string };
}

interface DaySessionState {
  daySession: DaySession | null;
  activeShift: { id: string; openFloat: number; startedAt: string } | null;
  isDayOpen: boolean;
  yesterdayClosed: boolean;
  today: string;
  defaultFloat: number;
  isLoading: boolean;
  fetchStatus: () => Promise<void>;
  openDay: () => Promise<void>;
  closeDay: (closeNotes?: string) => Promise<any>;
  startShift: () => Promise<void>;
  closeShift: (closeFloat: number, closeNotes?: string) => Promise<any>;
  forceClosePrevious: () => Promise<void>;
  reopenDay: (reason: string) => Promise<void>;
}

export const useDaySessionStore = create<DaySessionState>((set, get) => ({
  daySession: null,
  activeShift: null,
  isDayOpen: false,
  yesterdayClosed: true,
  today: new Date().toISOString().slice(0, 10),
  defaultFloat: 0,
  isLoading: true,

  fetchStatus: async () => {
    try {
      const { data } = await api.get('/day-session/current');
      set({
        daySession: data.daySession,
        activeShift: data.activeShift,
        isDayOpen: data.isDayOpen,
        yesterdayClosed: data.yesterdayClosed,
        today: data.today,
        defaultFloat: parseFloat(data.defaultFloat) || 0,
        isLoading: false,
      });
    } catch {
      set({ isLoading: false });
    }
  },

  openDay: async () => {
    await api.post('/day-session/open');
    await get().fetchStatus();
  },

  closeDay: async (closeNotes?: string) => {
    const { data } = await api.post('/day-session/close', { closeNotes });
    await get().fetchStatus();
    return data;
  },

  startShift: async () => {
    await api.post('/day-session/shift/start');
    await get().fetchStatus();
  },

  closeShift: async (closeFloat: number, closeNotes?: string) => {
    const { data } = await api.post('/day-session/shift/close', { closeFloat, closeNotes });
    await get().fetchStatus();
    return data;
  },

  forceClosePrevious: async () => {
    await api.post('/day-session/force-close-previous');
    await get().fetchStatus();
  },

  reopenDay: async (reason: string) => {
    await api.post('/day-session/reopen', { reason });
    await get().fetchStatus();
  },
}));
