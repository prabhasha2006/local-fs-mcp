import { ArrowDownRight, ArrowRight, Command, FolderOpen, LockKeyhole, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { createRoot } from 'react-dom/client';
import { Admin } from './admin';
import './index.css';

function App() {
  return (
    <div className="site-shell">
      <header className="site-nav">
        <a className="site-brand" href="/"><span className="site-mark"><Command size={19} /></span>localpilot<span className="site-brand-muted">/ server</span></a>
        <a className="nav-admin" href="/admin">Admin console <ArrowRight size={15} /></a>
      </header>
      <main className="site-main">
        <section className="site-hero">
          <span className="site-eyebrow">A BETTER WAY TO CONNECT YOUR TOOLS</span>
          <h1>Your workspace.<br /><em>Your rules.</em></h1>
          <p className="site-lead">A secure bridge between AI tools and the folders on your computer. Stay in control of what gets shared, changed and run.</p>
          <a className="site-primary" href="/admin">Open server console <ArrowDownRight size={17} /></a>
          <div className="hero-caption"><span className="hero-line" />LOCALPILOT SERVER · CONTROLLED ACCESS</div>
        </section>
        <section className="site-principles">
          <div className="principle-intro"><span className="site-eyebrow">BUILT AROUND CONTROL / 01</span><h2>Powerful tools.<br />Clear boundaries.</h2></div>
          <div className="principle-list">
            <article><span><FolderOpen size={18} /></span><div><h3>Your folders stay yours.</h3><p>Choose exactly which folders are available to connected tools. Nothing is shared by default.</p></div></article>
            <article><span><ShieldCheck size={18} /></span><div><h3>Changes stay reviewable.</h3><p>Keep visibility over proposed edits and the actions performed through your connection.</p></div></article>
            <article><span><Radio size={18} /></span><div><h3>Know what is happening.</h3><p>Monitor connected devices and usage from one focused server dashboard.</p></div></article>
          </div>
        </section>
        <section className="site-note">
          <div><span className="site-eyebrow">THE SERVER / 02</span><h2>One clear view<br />of every connection.</h2></div>
          <div className="site-note-copy"><p>LocalPilot Server provides a hosted connection for your devices, with account-level usage statistics and a live administration console.</p><a href="/admin">Visit the admin console <ArrowRight size={15} /></a></div>
        </section>
        <footer className="site-footer"><a className="site-brand" href="/"><span className="site-mark"><Command size={17} /></span>localpilot</a><span>TOOLS WITH CLEAR BOUNDARIES.</span><span>© 2027 LOCALPILOT</span></footer>
      </main>
      <style>{`
        .site-shell { min-height:100vh; color:#eee; background:#090909; font-family:'DM Sans',sans-serif; }
        .site-nav { height:74px; padding:0 clamp(22px,7vw,112px); display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #242424; }
        .site-brand { display:inline-flex; align-items:center; gap:10px; color:#f0f0ec; text-decoration:none; font-size:15px; font-weight:600; letter-spacing:-.04em; }
        .site-mark { width:34px; height:34px; display:grid; place-items:center; border:1px solid #3a3a3a; border-radius:11px; background:#151515; }
        .site-brand-muted { color:#777; font-weight:400; }
        .nav-admin { display:inline-flex; align-items:center; gap:9px; color:#c9c9c3; text-decoration:none; font-size:12px; }
        .site-main { width:min(1120px,calc(100% - 48px)); margin:auto; }
        .site-hero { min-height:660px; padding:116px 0 64px; display:flex; flex-direction:column; align-items:flex-start; }
        .site-eyebrow { color:#81817c; font:10px 'DM Mono',monospace; letter-spacing:.15em; }
        .site-hero h1 { margin:25px 0 18px; color:#f1f0eb; font:500 clamp(62px,9vw,112px)/.9 'Newsreader',Georgia,serif; letter-spacing:-.065em; }
        .site-hero h1 em { color:#888883; font-weight:400; }
        .site-lead { max-width:510px; margin:10px 0 30px; color:#999994; font-size:16px; line-height:1.8; }
        .site-primary { min-height:48px; padding:0 18px; display:inline-flex; align-items:center; gap:28px; border:1px solid #eee; border-radius:9px; color:#090909; background:#eee; text-decoration:none; font-size:12px; font-weight:600; transition:background .18s; }
        .site-primary:hover { background:#fff; }
        .hero-caption { margin-top:auto; display:flex; align-items:center; gap:12px; color:#686863; font:10px 'DM Mono',monospace; letter-spacing:.12em; }
        .hero-line { width:35px; height:1px; background:#555; }
        .site-principles { padding:78px 0 92px; display:grid; grid-template-columns:.9fr 1.1fr; gap:100px; border-top:1px solid #242424; }
        .site-principles h2,.site-note h2 { margin:14px 0 0; color:#eee; font:500 clamp(38px,5vw,58px)/1 'Newsreader',Georgia,serif; letter-spacing:-.05em; }
        .principle-list { display:grid; }
        .principle-list article { padding:19px 0; display:grid; grid-template-columns:40px 1fr; gap:16px; border-bottom:1px solid #222; }
        .principle-list article:first-child { padding-top:0; }
        .principle-list article > span { width:34px; height:34px; display:grid; place-items:center; border:1px solid #303030; border-radius:10px; color:#aaa; }
        .principle-list h3 { margin:0 0 5px; color:#e7e7e2; font-size:14px; font-weight:500; }
        .principle-list p { max-width:440px; margin:0; color:#858580; font-size:12px; line-height:1.8; }
        .site-note { padding:72px 0 90px; display:grid; grid-template-columns:1fr 1fr; gap:100px; border-top:1px solid #242424; }
        .site-note-copy { align-self:end; }
        .site-note-copy p { max-width:450px; margin:0 0 18px; color:#999994; font-size:14px; line-height:1.8; }
        .site-note-copy a { display:inline-flex; align-items:center; gap:9px; color:#e5e5df; text-decoration:none; font-size:12px; }
        .site-footer { min-height:90px; display:flex; align-items:center; justify-content:space-between; gap:20px; border-top:1px solid #242424; color:#62625d; font:9px 'DM Mono',monospace; letter-spacing:.1em; }
        .site-footer .site-brand { font-family:'DM Sans',sans-serif; font-size:13px; letter-spacing:-.03em; }
        @media(max-width:700px) {
          .site-main { width:calc(100% - 36px); }
          .site-hero { min-height:590px; padding-top:95px; }
          .site-principles,.site-note { grid-template-columns:1fr; gap:36px; padding:60px 0; }
          .site-footer { flex-wrap:wrap; padding:22px 0; }
        }
      `}</style>
    </div>
  );
}

const isDevices = location.pathname === '/admin/devices' || location.pathname === '/admin/devices/';
const isAdmin = isDevices || location.pathname === '/admin' || location.pathname === '/admin/';
createRoot(document.getElementById('root')!).render(isAdmin ? <Admin devicesPage={isDevices} /> : <App />);

