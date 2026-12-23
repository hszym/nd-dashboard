import type { Metadata } from "next";
import { readShareToken, sharedDeals } from "@/lib/share-link";
import SharedPresentations from "@/components/SharedPresentations";

export const metadata: Metadata = {
  title: "ND Group",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Public, no account: what a prospect sees when they open a 48-hour link. */
export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = readShareToken(token);
  const deals = share ? await sharedDeals(share.c) : [];

  if (!share || deals.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-center text-slate-300">
        This link has expired. Ask your contact at ND Group for a new one.
      </div>
    );
  }

  return (
    <SharedPresentations
      token={token}
      preparedFor={share.n}
      expiresAt={new Date(share.e * 1000).toISOString()}
      // Only what the page shows goes to the browser (not where the file is stored).
      deals={deals.map(({ id, name, pitch, logo_url, brand_colors }) => ({ id, name, pitch, logo_url, brand_colors }))}
    />
  );
}
