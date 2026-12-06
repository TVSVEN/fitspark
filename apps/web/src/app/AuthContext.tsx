import { createContext, useContext, useEffect, useState } from 'react';
import { ApiError, api, type Assessment } from '../lib/api';

export interface User { id:string; fullName:string; email:string; profile:Record<string,unknown>; assessment:Assessment|null; }
interface AuthValue { user:User|null; loading:boolean; slow:boolean; connectionError:string; retryConnection:()=>void; signIn:(email:string,password:string)=>Promise<User>; signUp:(fullName:string,email:string,password:string)=>Promise<User>; signOut:()=>Promise<void>; refreshUser:()=>Promise<User>; }
const AuthContext=createContext<AuthValue|null>(null);
export function AuthProvider({children}:{children:React.ReactNode}) {
  const [user,setUser]=useState<User|null>(null),[loading,setLoading]=useState(true);
  const refreshUser=async()=>{const result=await api<{user:User}>('/api/auth/me');setUser(result.user);return result.user;};
  const [slow,setSlow]=useState(false);
  const [connectionError,setConnectionError]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 75000);
    const slowTimer = window.setTimeout(() => setSlow(true), 4000);
    let retryTimer: number | undefined;
    let disposed = false;
    async function restore() {
      try {
        const session = await api<{user:User}>('/api/auth/me', {signal:controller.signal});
        if (!disposed) { setUser(session.user); setLoading(false); }
      } catch (error) {
        if (disposed) return;
        if (error instanceof ApiError && error.status === 401) {
          setUser(null);
          setLoading(false);
        } else if (!controller.signal.aborted && navigator.onLine &&
            (!(error instanceof ApiError) || [502,503,504].includes(error.status))) {
          retryTimer = window.setTimeout(() => void restore(), 2500);
        } else {
          setConnectionError('FitSpark could not connect. Check your connection and try again.');
          setLoading(false);
        }
      }
    }
    void restore();
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(slowTimer);
      window.clearTimeout(retryTimer);
    };
  }, [attempt]);
  const value:AuthValue={user,loading,slow,connectionError,
    retryConnection:()=>{setSlow(false);setConnectionError('');setLoading(true);retry(value=>value+1);},
    signIn:async(email,password)=>{const r=await api<{user:User}>('/api/auth/login',{method:'POST',body:JSON.stringify({email,password})});setUser(r.user);return r.user;},
    signUp:async(fullName,email,password)=>{const r=await api<{user:User}>('/api/auth/register',{method:'POST',body:JSON.stringify({fullName,email,password})});setUser(r.user);return r.user;},
    signOut:async()=>{await api('/api/auth/logout',{method:'POST',body:'{}'});setUser(null);},refreshUser};
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth(){const value=useContext(AuthContext);if(!value)throw new Error('useAuth must be used inside AuthProvider');return value;}
