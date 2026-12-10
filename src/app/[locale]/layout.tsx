import type { Metadata, Viewport } from "next";
import { Fraunces, Schibsted_Grotesk } from "next/font/google";
import type { Session } from "next-auth";
import { getMessages, getLocale } from "next-intl/server";
import "../globals.css";
import { I18nProvider } from "@/components/I18nProvider";
import { PwaRegister } from "@/components/PwaRegister";
import { SessionProvider } from "@/components/SessionProvider";
import { auth } from "@/lib/auth";
import { DEFAULT_TIMEZONE } from "@/lib/constants";

const fraunces = Fraunces({
  subsets: ["latin", "latin-ext"],
  axes: ["SOFT", "WONK", "opsz"],
  variable: "--font-fraunces",
  display: "swap",
});

const schibsted = Schibsted_Grotesk({
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
  variable: "--font-schibsted",
  display: "swap",
});

/**
 * The signed-in session, or null when there is none or auth can't run. Without AUTH_SECRET
 * (as in E2E), auth() answers with an error object instead of a session, so only a session
 * with a user counts.
 */
async function getInitialSession(): Promise<Session | null> {
  try {
    const session = await auth();
    return session?.user ? session : null;
  } catch {
    return null;
  }
}

/** Where the app is served from. Link previews need absolute image URLs. */
function siteUrl(): URL {
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  return new URL(host ? `https://${host}` : `http://localhost:${process.env.PORT || 3000}`);
}

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  manifest: "/manifest.json",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f1e6" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1612" },
  ],
};

export default async function LocaleLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const session = await getInitialSession();

  return (
    <html lang={locale} className={`${fraunces.variable} ${schibsted.variable}`}>
      <body className="flex h-full min-h-full flex-col antialiased">
        <I18nProvider locale={locale} messages={messages} timeZone={DEFAULT_TIMEZONE}>
          <SessionProvider session={session}>{children}</SessionProvider>
        </I18nProvider>
        <PwaRegister />
      </body>
    </html>
  );
}
