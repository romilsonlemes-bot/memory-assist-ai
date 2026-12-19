import "./globals.css";

export const metadata = {
  title: "Memory Assist",
  description: "Manage caregiver connections and view approved memories.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body>{children}</body></html>;
}
