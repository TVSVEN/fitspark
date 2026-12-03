import { createContext, useContext, useEffect, useState } from 'react';
import { api, type Assessment } from '../lib/api';

export interface User { id:string; fullName:string; email:string; profile:Record<string,unknown>; assessment:Assessment|null; }
interface AuthValue { user:User|null; loading:boolean; signIn:(email:string,password:string)=>Promise<User>; signUp:(fullName:string,email:string,password:string)=>Promise<User>; signOut:()=>Promise<void>; refreshUser:()=>Promise<User>; }
const AuthContext=createContext<AuthValue|null>(null);
export function AuthProvider({children}:{children:React.ReactNode}) {
  const [user,setUser]=useState<User|null>(null),[loading,setLoading]=useState(true);
  const refreshUser=async()=>{const result=await api<{user:User}>('/api/auth/me');setUser(result.user);return result.user;};
  useEffect(()=>{refreshUser().catch(()=>setUser(null)).finally(()=>setLoading(false));},[]);
  const value:AuthValue={user,loading,
    signIn:async(email,password)=>{const r=await api<{user:User}>('/api/auth/login',{method:'POST',body:JSON.stringify({email,password})});setUser(r.user);return r.user;},
    signUp:async(fullName,email,password)=>{const r=await api<{user:User}>('/api/auth/register',{method:'POST',body:JSON.stringify({fullName,email,password})});setUser(r.user);return r.user;},
    signOut:async()=>{await api('/api/auth/logout',{method:'POST',body:'{}'});setUser(null);},refreshUser};
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth(){const value=useContext(AuthContext);if(!value)throw new Error('useAuth must be used inside AuthProvider');return value;}
