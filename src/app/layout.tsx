import type { Metadata, Viewport } from "next";
import { APP_NAME } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "CRM e gestão de clientes",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#3b46d9" };
// Toda página é renderizada por requisição: necessário para a CSP com nonce (scripts de páginas estáticas seriam bloqueados).
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
