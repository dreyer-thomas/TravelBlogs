import { getServerSession } from "next-auth";

import { authOptions } from "./auth-options";
import { getShareViewerState, type ShareViewerState } from "./comments";
import { describeSendFailure } from "./email";

/**
 * Who is looking at a share page (Stories 19.2, 19.5), for the comment section and the
 * create-account / join prompt only. Server-only. Pass `userId` when the caller already has the
 * session (null = anonymous); omit it to read the session here. The share page must never break
 * because of the prompt: an unreadable session counts as anonymous (create account / sign in still
 * work), a failed access check for a known user as "signed in" (joining is idempotent).
 */
export const resolveShareViewer = async (
  tripId: string,
  userId?: string | null,
): Promise<ShareViewerState> => {
  let id: string | null | undefined = userId;
  if (id === undefined) {
    try {
      id = (await getServerSession(authOptions))?.user?.id;
    } catch (error) {
      console.error("Failed to resolve share viewer", describeSendFailure(error));
      return "anonymous";
    }
  }
  if (!id) {
    return "anonymous";
  }
  try {
    return await getShareViewerState(tripId, id);
  } catch (error) {
    console.error("Failed to resolve share viewer", describeSendFailure(error));
    return "signedIn";
  }
};
