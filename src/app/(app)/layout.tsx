import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth-server";
import { ViewerProvider } from "@/lib/viewer";
import AppChrome from "@/components/AppChrome";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The proxy already sends signed-out visitors to /login; this covers a session
  // that expired between the two.
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  return (
    <ViewerProvider viewer={viewer}>
      <AppChrome>{children}</AppChrome>
    </ViewerProvider>
  );
}
