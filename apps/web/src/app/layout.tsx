import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Release Risk Reviewer",
  description: "Read-only AI-first release-risk investigation dashboard",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="site-nav">
            <Link href="/" className="brand">
              AI Release Risk Reviewer
            </Link>
            <nav className="nav-links">
              <Link href="/pull-requests" className="nav-link">
                Dashboard
              </Link>
              <Link href="/health" className="nav-link">
                Health
              </Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
