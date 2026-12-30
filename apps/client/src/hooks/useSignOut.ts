import { PATHNAMES } from '@/lib/paths/pathnames';
import { useSignout } from '@/stores/auth/auth-store';
import { useNavigate } from '@tanstack/react-router';

/** Ends the session and returns the user to the sign-in page. */
export function useSignOut(): () => void {
  const signout = useSignout();
  const navigate = useNavigate();

  return () => {
    signout();
    void navigate({ ...PATHNAMES.signIn() });
  };
}
