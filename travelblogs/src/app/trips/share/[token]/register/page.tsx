import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import RegisterForm from "../../../../../components/account/register-form";
import { authOptions } from "../../../../../utils/auth-options";
import { prisma } from "../../../../../utils/db";

export const dynamic = "force-dynamic";

// The share token is in the URL: never send it on as a Referer, never index the page.
export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type RegisterPageProps = {
  params: Promise<{ token: string }> | { token: string };
};

/**
 * Story 19.5: self-registration through a share link. An unknown, revoked or regenerated token
 * shows the share "not found" page; a signed-in visitor goes back to the share page, where
 * "Join this trip" is offered instead.
 */
const RegisterPage = async ({ params }: RegisterPageProps) => {
  const { token } = await params;

  const shareLink = await prisma.tripShareLink.findUnique({
    where: { token },
    select: { trip: { select: { title: true } } },
  });
  if (!shareLink) {
    notFound();
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    redirect(`/trips/share/${token}`);
  }

  return <RegisterForm token={token} tripTitle={shareLink.trip.title} />;
};

export default RegisterPage;
