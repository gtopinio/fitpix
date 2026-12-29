import type { Metadata } from "next";
import Link from "next/link";
import { ClientReady } from "@/components/client-ready";
import "./globals.css";

export const metadata: Metadata = {
  title: "FitPix",
  description:
    "Compress images to a target file size in your browser. Images never leave your device.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <ClientReady />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        <header className="border-b border-border">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-primary" />
              FitPix
            </Link>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Everything stays on your device
            </p>
          </div>
        </header>
        <div className="flex flex-1 flex-col">{children}</div>
        <footer className="border-t border-border">
          <div className="mx-auto w-full max-w-5xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
            FitPix compresses images in your browser. Images, names, and metadata are never
            uploaded.
          </div>
        </footer>
      </body>
    </html>
  );
}
