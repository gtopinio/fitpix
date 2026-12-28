import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FitPix",
  description: "Compress images to a target file size in your browser.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
