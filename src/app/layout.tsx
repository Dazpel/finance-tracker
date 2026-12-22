import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";
import { Roboto_Flex } from "next/font/google";
import { Providers } from "./providers";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getWebSession } from "@lib/auth/getWebSession";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import PageLoader from "@components/PageLoader/PageLoader";
import "./globals.css";

export const metadata: Metadata = {
  title: "MoneyEye",
  description: "MoneyEye",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "white" },
    { media: "(prefers-color-scheme: dark)", color: "black" },
  ],
};

const roboto = Roboto_Flex({
  subsets: ["latin"],
  display: "swap",
  weight: ["100", "300", "400", "500", "700"],
  variable: "--font-roboto",
});

// Fails closed: signed out or not whitelisted renders Unauthorized, and a database
// failure throws to global-error. Pages render in parallel with this layout, and it
// doesn't re-run on client navigation, so pages must check the user themselves too.
async function AuthGate({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const session = await getWebSession();

  return (
    <Providers
      session={session}
      themeProps={{ attribute: "class", defaultTheme: "dark" }}
    >
      {children}
    </Providers>
  );
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html suppressHydrationWarning dir="ltr" lang="en">
      <body className={`${roboto.variable} h-screen overflow-hidden`} suppressHydrationWarning>
        <Suspense fallback={<PageLoader />}>
          <AuthGate>{children}</AuthGate>
        </Suspense>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
