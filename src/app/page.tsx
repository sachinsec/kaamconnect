"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, Bot, BriefcaseBusiness, Check, ChevronDown,
  CookingPot, Hammer, HeartHandshake, House, MapPin, Paintbrush, Search,
  ShieldCheck, Sparkles, Wrench, Zap,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

const categories = [
  { id: "home_repair", title: "Home repairs", hindi: "घर की मरम्मत", icon: House, color: "blue", description: "Small fixes to bigger jobs" },
  { id: "electrician", title: "Electricians", hindi: "इलेक्ट्रीशियन", icon: Zap, color: "amber", description: "Wiring, fans & more" },
  { id: "plumber", title: "Plumbers", hindi: "प्लंबर", icon: Wrench, color: "teal", description: "Leaks, taps & fittings" },
  { id: "appliance_repair", title: "Appliance repair", hindi: "उपकरण मरम्मत", icon: CookingPot, color: "purple", description: "Help with home appliances" },
  { id: "painter", title: "Painting", hindi: "पेंटिंग", icon: Paintbrush, color: "rose", description: "Refresh your space" },
  { id: "carpenter", title: "Carpentry", hindi: "बढ़ई का काम", icon: Hammer, color: "green", description: "Furniture & woodwork" },
];

export default function Home() {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  const [location, setLocation] = useState("");

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (problem.trim()) params.set("q", problem.trim());
    if (location.trim()) params.set("location", location.trim());
    router.push(`/services${params.size ? `?${params.toString()}` : ""}`);
  }

  return (
    <main>
      <SiteHeader />
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-copy">
            <div className="hero-eyebrow"><span className="eyebrow-icon"><Sparkles size={13} /></span> YOUR NEIGHBOURHOOD, CONNECTED</div>
            <h1>Your Local Solution<br />Starts <span>Here.</span></h1>
            <p className="hero-subtitle">Find trusted local professionals for everyday problems.</p>
            <form className="service-search" id="service-search" onSubmit={onSearch}>
              <div className="search-prompt"><span className="prompt-icon"><Sparkles size={18} /></span><label className="sr-only" htmlFor="problem">What do you need help with?</label><input id="problem" value={problem} onChange={(event) => setProblem(event.target.value)} placeholder="What do you need help with?" /><span className="ai-label"><Bot size={14} /> AI assisted</span></div>
              <div className="search-bottom"><label className="location-input"><MapPin size={18} /><span className="sr-only">Your area or PIN code</span><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Your area or PIN code" /><ChevronDown size={15} /></label><button className="button button-primary search-submit" type="submit"><Search size={17} /><span>Find a Service</span><ArrowRight size={16} /></button></div>
            </form>
            <div className="search-helper"><span className="helper-check"><Check size={12} /></span> Describe it in your own words — Hindi or English.</div>
            <div className="hero-trust-row"><span><ShieldCheck size={17} /> Local professionals</span><i /><span><HeartHandshake size={17} /> Simple, personal service</span></div>
          </div>
          <div className="hero-art" aria-label="Illustration of local home services">
            <div className="art-grid-lines" />
            <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
            <div className="art-main-card"><div className="art-window-top"><span /><span /><span /><b>YOUR LOCAL NETWORK</b></div><div className="art-home"><div className="home-roof" /><div className="home-body"><span className="home-window window-one" /><span className="home-window window-two" /><span className="home-door" /></div><span className="home-plant plant-one" /><span className="home-plant plant-two" /></div><div className="art-card-bottom"><span className="art-status"><i /> Here when you need us</span><span className="art-sparkle"><Sparkles size={18} /></span></div></div>
            <div className="floating-service float-electric"><span><Zap size={17} /></span><div><b>Electrical</b><small>Help with the wiring</small></div></div>
            <div className="floating-service float-plumbing"><span><Wrench size={17} /></span><div><b>Plumbing</b><small>Fix a leak or a tap</small></div></div>
            <div className="floating-ai"><span><Sparkles size={17} /></span> Tell us what’s wrong</div>
            <div className="art-caption"><span className="caption-dot" /> CONNECTING LOCAL SKILLS TO LOCAL NEEDS</div>
          </div>
        </div>
      </section>

      <section className="category-section" id="categories">
        <div className="section-topline"><div><span className="section-eyebrow">A GOOD PLACE TO START</span><h2>What do you need help with?</h2><p>Choose a service, or just tell us what’s going on.</p></div><Link className="view-all-link" href="/services">Explore all services <ArrowUpRight size={16} /></Link></div>
        <div className="category-grid">{categories.map(({ id, title, hindi, icon: Icon, color, description }, index) => <Link className="category-card" href={`/services?category=${encodeURIComponent(id)}`} key={title}><div className={`category-icon icon-${color}`}><Icon size={22} strokeWidth={1.8} /></div><span className="card-index">0{index + 1}</span><h3>{title}</h3><span className="category-hindi">{hindi}</span><p>{description}</p><span className="category-arrow"><ArrowUpRight size={16} /></span></Link>)}</div>
        <div className="category-hint"><span className="hint-spark"><Sparkles size={16} /></span><p><b>Not sure which service you need?</b> Describe the problem above and let our AI assistant guide you.</p><a href="#service-search">Try the AI search <ArrowRight size={15} /></a></div>
      </section>

      <section className="how-section" id="how-it-works"><div className="how-heading"><span className="section-eyebrow">NO GUESSWORK. JUST A GOOD START.</span><h2>Getting help should<br />feel <span>straightforward.</span></h2><p>A few simple steps to connect with the kind of local help you’re looking for.</p></div><div className="how-steps"><article><span className="step-number">01</span><span className="step-icon step-blue"><Search size={20} /></span><h3>Tell us what’s up</h3><p>Write a few words about your problem — in Hindi or English.</p></article><article><span className="step-number">02</span><span className="step-icon step-indigo"><Sparkles size={20} /></span><h3>Find the right service</h3><p>Get helpful guidance and explore relevant local services.</p></article><article><span className="step-number">03</span><span className="step-icon step-green"><HeartHandshake size={20} /></span><h3>Connect with a pro</h3><p>Review service details and reach out to a professional that fits.</p></article></div></section>

      <section className="mode-section" aria-label="Choose how to use KaamConnect"><div className="mode-intro"><span className="section-eyebrow">ONE COMMUNITY, TWO WAYS TO CONNECT</span><h2>What brings you<br />to KaamConnect?</h2><p>Whether you need a hand or are ready to lend one, there’s a place for you here.</p></div><div className="mode-cards"><Link href="/register?role=customer" className="mode-card customer-mode"><span className="mode-card-icon"><Search size={20} /></span><span className="mode-label">I NEED A HAND</span><h3>Find help nearby</h3><p>Tell us what you need and explore local service options.</p><span className="mode-cta">Find a Service <ArrowRight size={17} /></span><span className="mode-decoration customer-decoration"><House size={72} strokeWidth={1} /></span></Link><Link href="/register?role=provider" className="mode-card provider-mode"><span className="mode-card-icon"><BriefcaseBusiness size={20} /></span><span className="mode-label">I HAVE A SKILL</span><h3>Become a Provider</h3><p>Put your skills to work and connect with people in your area.</p><span className="mode-cta">Join as a professional <ArrowRight size={17} /></span><span className="mode-decoration provider-decoration"><Wrench size={70} strokeWidth={1} /></span></Link></div></section>

      <section className="closing-cta"><div className="closing-icon"><Sparkles size={21} /></div><div><h2>Something needs fixing?</h2><p>Start by telling us what’s going on.</p></div><Link href="#service-search" className="button button-white">Find a Service <ArrowRight size={17} /></Link></section>
      <SiteFooter />
    </main>
  );
}
