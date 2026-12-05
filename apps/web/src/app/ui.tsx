import { prepareRoute } from '../lib/route-modules';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Activity, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Dumbbell, Home, Leaf, MapPin, Search, Settings2, Sparkles, UserRound, X } from 'lucide-react';
import { useAuth } from './AuthContext';

export function Brand({light=false}:{light?:boolean}){return <div className={`brand ${light?'brand-light':''}`}><span className="brand-icon"><Sparkles size={17}/></span><span>fitspark</span><span className="brand-dot">.</span></div>}
export function Button({children,onClick,type='button',variant='primary',disabled=false,className='',...props}:{children:React.ReactNode;onClick?:()=>void;type?:'button'|'submit';variant?:'primary'|'quiet'|'outline'|'lime';disabled?:boolean;className?:string;[key:string]:unknown}){return <button type={type} onClick={onClick} disabled={disabled} className={`button button-${variant} ${className}`} {...props}>{children}</button>}
const nav=[
  {to:'/overview',label:'Overview',icon:Home},
  {to:'/plan',label:'My workout plan',icon:CalendarDays},
  {to:'/exercises',label:'Exercise library',icon:Search},
  {to:'/home-workouts',label:'Workout at home',icon:Dumbbell},
  {to:'/strength',label:'Strength tracker',icon:ChartNoAxesCombined},
  {to:'/nutrition',label:'Diet & nutrition',icon:Leaf},
  {to:'/gyms',label:'Find gyms',icon:MapPin},
];
export function AppShell({children,title}:{children:React.ReactNode;title:string}){
  const {user,signOut}=useAuth(),navigate=useNavigate(),location=useLocation();
  const mobileNav=[nav[0],nav[1],nav[2],nav[5],nav[4]];
  const logout=async()=>{await signOut();navigate('/signin')};
  return <div className="app-frame"><header className="desktop-masthead"><Brand/><nav className="masthead-nav">{nav.map(({to,label})=><NavLink key={to} to={to} onPointerEnter={()=>prepareRoute(to)} onFocus={()=>prepareRoute(to)} className={({isActive})=>isActive?'active':''}>{label==='Overview'?'Dashboard':label==='My workout plan'?'Training plan':label==='Exercise library'?'Exercises':label==='Strength tracker'?'Progress':label==='Diet & nutrition'?'Nutrition':label==='Find gyms'?'Gyms':label}</NavLink>)}</nav><div className="masthead-actions"><span className="masthead-date">{new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric'}).format(new Date())}</span><button onClick={()=>navigate('/profile')} aria-label="Profile" className="masthead-avatar">{user?.fullName?.charAt(0)||'F'}</button><button onClick={logout} className="masthead-signout">Sign out</button></div></header>
    <div className="mobile-head"><Brand/><button onClick={()=>navigate('/profile')} aria-label="Profile"><UserRound size={19}/></button></div>
    <main className="app-main"><header className="page-top"><div><span className="crumb">FITSPARK <i>/</i> {title.toUpperCase()}</span><h1>{title}</h1></div><div className="top-right"><span className="current-date">{new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric'}).format(new Date())}</span><button aria-label="Profile" onClick={()=>navigate('/profile')} className="top-avatar">{user?.fullName?.charAt(0)||'F'}</button></div></header><div className="page-content fs-enter" key={location.pathname}>{children}</div></main>
    <nav className="mobile-nav">{mobileNav.map(({to,label,icon:Icon})=><NavLink key={to} to={to} onPointerEnter={()=>prepareRoute(to)} onFocus={()=>prepareRoute(to)} className={({isActive})=>isActive?'current':''}><Icon size={19}/><span>{label==='Overview'?'Home':label==='My workout plan'?'Plan':label==='Exercise library'?'Explore':label==='Diet & nutrition'?'Nutrition':'Progress'}</span></NavLink>)}</nav>
  </div>
}
export function AuthFrame({children}:{children:React.ReactNode}){return <div className="auth-frame"><section className="auth-art"><Brand light/><div className="auth-art-content"><span className="eyebrow light-eyebrow">FIND YOUR OWN RHYTHM</span><h1>Move with<br/><em>purpose.</em></h1><p>Training that meets you where you are and helps you find what you’re capable of.</p><div className="auth-bloom"><div className="bloom-core">F</div><i/><i/><i/><i/></div><span className="auth-art-foot">YOUR SPACE TO GROW · FITSPARK</span></div></section><main className="auth-main"><div className="auth-content">{children}<p className="auth-legal">FitSpark offers general fitness guidance. It is not a medical service.</p></div></main></div>}
export function Eyebrow({children}:{children:React.ReactNode}){return <p className="eyebrow">{children}</p>}
export function SectionTitle({eyebrow,title,action}:{eyebrow?:string;title:string;action?:React.ReactNode}){return <div className="section-title"><div>{eyebrow&&<Eyebrow>{eyebrow}</Eyebrow>}<h2>{title}</h2></div>{action}</div>}
export function Toast({children,onClose}:{children:React.ReactNode;onClose:()=>void}){return <div className="toast"><span className="toast-mark">✓</span>{children}<button onClick={onClose} aria-label="Dismiss"><X size={15}/></button></div>}

