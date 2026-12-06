import React from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { AuthProvider, useAuth } from './app/AuthContext';
import { routeModules } from './lib/route-modules';
import { AuthFrame } from './app/ui';
import { ApiError, api } from './lib/api';
import App from './ui/App';
import './ui/styles.css';
import './ui/redesign.css';
import './ui/clarity.css';
import './ui/motion.css';
import './ui/mobile.css';

const AssessmentWizard=React.lazy(routeModules['/assessment']);

function Gate({children}:{children:React.ReactNode}){const {user,loading}=useAuth();if(loading)return <div className="loading-screen"><span className="brand-icon">✳</span><p>Finding your rhythm…</p></div>;return user?<>{children}</>:<Navigate to="/signin" replace/>}
function Auth({mode}:{mode:'signin'|'signup'}){
  const {signIn,signUp}=useAuth();
  const [name,setName]=React.useState(''),[email,setEmail]=React.useState(''),[password,setPassword]=React.useState(''),[confirm,setConfirm]=React.useState('');
  const [busy,setBusy]=React.useState(false),[resetBusy,setResetBusy]=React.useState(false),[terms,setTerms]=React.useState(false),[error,setError]=React.useState(''),[fieldErrors,setFieldErrors]=React.useState<Record<string,string>>({});
  const [slowSubmit,setSlowSubmit]=React.useState(false);
  React.useEffect(() => {
    if (!busy) { setSlowSubmit(false); return; }
    const timer = window.setTimeout(() => setSlowSubmit(true), 4000);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const [showPassword,setShowPassword]=React.useState(false),[showConfirm,setShowConfirm]=React.useState(false);
  const navigate=useNavigate();
  const clearField=(field:string)=>setFieldErrors(current=>{const next={...current};delete next[field];return next});
  async function submit(e:React.FormEvent){
    e.preventDefault();setError('');setFieldErrors({});
    if(mode==='signup'&&!terms){setError('Please agree to the terms and privacy notice to create an account.');return}
    if(mode==='signup'&&password.length<10){setFieldErrors({password:'Use at least 10 characters.'});return}
    if(mode==='signup'&&password!==confirm){setFieldErrors({confirm:'These passwords do not match.'});return}
    setBusy(true);
    try{const account=mode==='signup'?await signUp(name,email,password):await signIn(email,password);navigate(mode==='signup'&&!account.assessment?'/assessment':'/overview')}
    catch(e){
      if(e instanceof ApiError&&e.fields){
        setFieldErrors(e.fields);
        if(e.fields.email?.toLowerCase().includes('already exists'))setError('An account already uses this email. Sign in instead.');
        else setError('Please check the field message below and try again.');
      } else setError(e instanceof Error?e.message:'Please try again.');
    }finally{setBusy(false)}
  }
  async function requestPasswordReset(){
    setError('');if(!email.trim()){setError('Enter your email address first, then choose Forgot password.');return}
    setResetBusy(true);try{await api('/api/auth/reset-request',{method:'POST',body:JSON.stringify({email})});setError('If that account exists, reset instructions will be sent to your email.')}catch(e){setError(e instanceof Error?e.message:'Password reset is unavailable right now.')}finally{setResetBusy(false)}
  }
  const fieldError=(field:string)=>(fieldErrors[field]?<small className="field-error" id={`${field}-error`}>{fieldErrors[field]}</small>:null);
  return <main key={mode} className={`campaign-page fs-enter campaign-auth ${mode==='signup'?'auth-register':'auth-login'}`}>
    <section className="auth-visual"><img className="auth-visual-photo" src="/images/fitspark-auth-campaign.png" alt=""/><div className="auth-visual-shade"/><header className="auth-visual-header"><Link className="campaign-mark" to="/"><span>✳</span> FITSPARK</Link><span>TRAINING FOR YOUR RHYTHM</span></header><div className="auth-pulse" aria-hidden="true"><svg viewBox="0 0 760 110" preserveAspectRatio="none"><path d="M0 58h210l17-5 13 8 18-2 16-51 19 92 18-63 14 18h36l13-5 14 8 18-3 16-35 18 55 16-30h34l16-7 11 5h230"/></svg></div><div className="auth-editorial"><span className="campaign-kicker"><i/> PERSONAL FITNESS, REIMAGINED</span><h1>OWN YOUR<br/><em>NEXT LEVEL.</em></h1><p>Personalised training. Thoughtful progress.<br/>Built around the way you move.</p><div className="auth-data-chips" aria-label="FitSpark principles"><span><i/> YOUR PACE</span><span><i/> YOUR PRACTICE</span><span><i/> YOUR PROGRESS</span></div><div className="editorial-rule"><span>MOVE · BUILD · RECOVER</span><b>YOUR SPACE TO GROW</b></div></div><footer className="auth-visual-footer"><span>TRAIN ANYWHERE</span><i/><span>MOVE AT YOUR PACE</span><i/><span>MADE AROUND YOU</span></footer></section>
    <section className="auth-side"><Link className="auth-side-back" to={mode==='signup'?'/signin':'/signup'}>← <span>{mode==='signup'?'Log in':'Sign up'}</span></Link><div className="auth-side-header"><span>✳ FITSPARK</span><small>YOUR TRAINING SPACE</small></div><form className={`campaign-form ${mode==='signup'?'register-form':'login-form'}`} onSubmit={submit} noValidate>
      <nav className="auth-mode-toggle" aria-label="Account access"><Link to="/signin" aria-current={mode==='signin'?'page':undefined} className={mode==='signin'?'selected':''}>Log in</Link><Link to="/signup" aria-current={mode==='signup'?'page':undefined} className={mode==='signup'?'selected':''}>Sign up</Link></nav><div className="form-eyebrow">{mode==='signup'?'CREATE YOUR SPACE':'MEMBER ACCESS'} <span>✳</span></div><h2>{mode==='signup'?'Start your training.':'Step back in.'}</h2><p className="form-deck">{mode==='signup'?'Your plan begins after you create your account.':'Your details stay private and secure.'}</p>
      {mode==='signup'&&<label>Your name<input required minLength={2} maxLength={80} autoComplete="name" value={name} aria-invalid={!!fieldErrors.fullName} aria-describedby={fieldErrors.fullName?'fullName-error':undefined} onChange={e=>{setName(e.target.value);clearField('fullName')}} placeholder="How should we call you?"/>{fieldError('fullName')}</label>}
      <label>Email address<input required type="email" autoComplete="email" value={email} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email?'email-error':undefined} onChange={e=>{setEmail(e.target.value);clearField('email')}} placeholder="you@example.com"/>{fieldError('email')}</label>
      <label>Password<div className="password-control"><input required type={showPassword?'text':'password'} minLength={10} maxLength={128} autoComplete={mode==='signup'?'new-password':'current-password'} value={password} aria-invalid={!!fieldErrors.password} aria-describedby={fieldErrors.password?'password-error':undefined} onChange={e=>{setPassword(e.target.value);clearField('password')}} placeholder={mode==='signup'?'At least 10 characters':'Your password'}/><button className="password-toggle" type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>{fieldError('password')}</label>
      {mode==='signin'&&<button type="button" className="auth-forgot" onClick={()=>void requestPasswordReset()} disabled={resetBusy}>{resetBusy?'Requesting…':'Forgot password?'}</button>}
      {mode==='signup'&&<label>Confirm password<div className="password-control"><input required type={showConfirm?'text':'password'} value={confirm} aria-invalid={!!fieldErrors.confirm} aria-describedby={fieldErrors.confirm?'confirm-error':undefined} onChange={e=>{setConfirm(e.target.value);clearField('confirm')}} placeholder="Type it once more"/><button className="password-toggle" type="button" onClick={()=>setShowConfirm(v=>!v)} aria-label={showConfirm?'Hide confirmation password':'Show confirmation password'} aria-pressed={showConfirm}>{showConfirm?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>{fieldError('confirm')}</label>}
      {mode==='signup'&&<label className="auth-terms"><input type="checkbox" checked={terms} onChange={e=>setTerms(e.target.checked)}/><span>I agree to FitSpark’s terms and privacy notice.<details><summary>Read the notice</summary><small>FitSpark uses your account and fitness entries to provide your plan and activity history. <a href="/privacy.html" target="_blank" rel="noreferrer">Read the privacy notice</a>.</small></details></span></label>}
      {error&&<div className="error-banner" role="alert">{error}{error.includes('Sign in instead')&&<> <Link to="/signin">Go to sign in</Link>.</>}</div>}
      {busy&&slowSubmit&&<p role="status" className="form-deck">FitSpark is waking up. This can take up to a minute.</p>}
      <button className="auth-submit" disabled={busy||(mode==='signup'&&!terms)}>{busy?'One moment…':mode==='signup'?'Create account':'Sign in'} <span>↗</span></button>
    </form><div className="campaign-auth-foot"><span>{mode==='signup'?'Already part of FitSpark?':'New to FitSpark?'}</span><Link to={mode==='signup'?'/signin':'/signup'}>{mode==='signup'?'Sign in here':'Create your account'} ↗</Link><small>FitSpark offers general fitness guidance, not medical care.</small></div></section>
  </main>
}

function Root(){const {user,loading,slow,connectionError,retryConnection}=useAuth();
  if(loading)return <div className="loading-screen" role="status"><span aria-hidden="true">✳</span><p>{slow?'FitSpark is waking up. This can take up to a minute.':'Finding your rhythm…'}</p></div>;
  if(connectionError)return <div className="loading-screen"><p role="alert">{connectionError}</p><button type="button" className="auth-submit" onClick={retryConnection}>Try again</button></div>;
  return <Routes><Route path="/" element={user?<Navigate to="/overview" replace/>:<Navigate to="/signin" replace/>}/><Route path="/welcome" element={<Navigate to={user?'/overview':'/signin'} replace/>}/><Route path="/signin" element={user?<Navigate to="/overview" replace/>:<Auth mode="signin"/>}/><Route path="/signup" element={user?<Navigate to="/overview" replace/>:<Auth mode="signup"/>}/><Route path="/assessment" element={<Gate><React.Suspense fallback={<div className="loading-screen" role="status">Loading assessment…</div>}><AssessmentWizard/></React.Suspense></Gate>}/><Route path="/*" element={<Gate><App/></Gate>}/></Routes>}

if (Capacitor.getPlatform() === 'android') {
  void NativeApp.addListener('backButton', ({canGoBack}) => {
    if (canGoBack) window.history.back();
    else void NativeApp.minimizeApp();
  });
}

if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><BrowserRouter><AuthProvider><Root/></AuthProvider></BrowserRouter></React.StrictMode>);
