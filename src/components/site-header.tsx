"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ChevronDown, Globe2, Menu, Search, X } from "lucide-react";

export function SiteHeader() {
  const [language, setLanguage] = useState<"EN" | "हिं" >("EN");
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" href="/" aria-label="KaamConnect home">
          <span className="brand-symbol" aria-hidden="true"><span /></span>
          <span className="brand-word">kaam<span>connect</span><b>AI</b></span>
        </Link>

        <nav className={`primary-nav${menuOpen ? " is-open" : ""}`} aria-label="Main navigation">
          <Link href="/services" onClick={() => setMenuOpen(false)}>Explore services</Link>
          <Link href="/#how-it-works" onClick={() => setMenuOpen(false)}>How it works</Link>
          <div className="mobile-nav-ctas">
            <Link href="/login">Log in</Link>
            <Link href="/register" className="button button-primary">Create account <ArrowRight size={16} /></Link>
          </div>
        </nav>

        <div className="header-actions">
          <Link className="header-search" href="/#service-search" aria-label="Go to service search"><Search size={17} /><span>Find a service</span></Link>
          <button className="language-switch" type="button" onClick={() => setLanguage(language === "EN" ? "हिं" : "EN")} aria-label={`Switch language; current language ${language}`}><Globe2 size={17} /><span>{language}</span><ChevronDown size={13} /></button>
          <Link className="login-link" href="/login">Log in</Link>
          <Link className="button button-primary header-join" href="/register">Get started <ArrowRight size={16} /></Link>
          <button className="menu-button" type="button" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>
        </div>
      </div>
    </header>
  );
}
