import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand-column">
          <Link className="brand footer-brand" href="/" aria-label="KaamConnect home"><span className="brand-symbol" aria-hidden="true"><span /></span><span className="brand-word">kaam<span>connect</span><b>AI</b></span></Link>
          <p>Good help, right around the corner.</p>
        </div>
        <div className="footer-link-group"><span>DISCOVER</span><Link href="/services">Browse services</Link><Link href="/#how-it-works">How it works</Link></div>
        <div className="footer-link-group"><span>GET STARTED</span><Link href="/register?role=customer">Find a professional</Link><Link href="/register?role=provider">Become a provider</Link><Link href="/login">Log in</Link></div>
      </div>
      <div className="footer-bottom"><span>© 2026 KaamConnect AI</span><span>Made for the neighbourhoods we call home <span className="footer-heart">♥</span></span></div>
    </footer>
  );
}
