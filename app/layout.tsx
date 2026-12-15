import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./sgq.css";
import "./plangecon-design.css";
import ContractGate from './contract-gate';
import './contracts.css';
import "./qist.css";
import PWAInstall from "./pwa-install";

export const metadata: Metadata = {
  title: "QIST | Quality Inspection System for Testing",
  applicationName: "QIST",
  description: "Plataforma de testes, inspeções e relatórios do Sistema de Gestão da Qualidade.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "QIST",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: "/icons/qist-q-64.png",
    shortcut: "/icons/qist-q-64.png",
    apple: "/icons/qist-q-180.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#082858",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body
        className="antialiased"
      >
        <ContractGate>{children}<PWAInstall /></ContractGate>
      </body>
    </html>
  );
}
