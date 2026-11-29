import { useEffect, useState } from 'react';
import { authState, subscribeAuth, type AuthState } from './auth';

/** Status akun yang ikut berubah saat login, logout, atau kredensial diganti. */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(authState);
  useEffect(() => subscribeAuth(setState), []);
  return state;
}
