import type { Metadata } from "next";
import { Fredoka, Inter, JetBrains_Mono, Nunito, Patrick_Hand, Space_Grotesk } from "next/font/google";
import { themeFromCookie } from "@/lib/guards";
import "./globals.css";

const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });
const body = Inter({ subsets: ["latin"], variable: "--font-body" });
const displayLight = Fredoka({ subsets: ["latin"], variable: "--font-display-light" });
const hand = Patrick_Hand({ subsets: ["latin"], weight: "400", variable: "--font-hand" });
const bodyLight = Nunito({ subsets: ["latin"], variable: "--font-body-light" });

export const metadata: Metadata = {
  title: "SkillLoop",
  description: "Learn one thing a week. Prove you understood it. Post it.",
};

const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|; )sl_theme=([^;]*)/);var t=m?decodeURIComponent(m[1]):"system";if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";}document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const theme = await themeFromCookie();
  return (
    <html
      lang="en"
      data-theme={theme}
      suppressHydrationWarning
      className={`${display.variable} ${mono.variable} ${body.variable} ${displayLight.variable} ${hand.variable} ${bodyLight.variable}`}
    >
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {children}
      </body>
    </html>
  );
}
