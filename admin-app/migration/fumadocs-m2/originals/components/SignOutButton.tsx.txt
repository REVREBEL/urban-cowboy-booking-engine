import { Button } from "./primitives/actions";

/** Preview-only sign-out control; the form is inert inside the design system. */
export function SignOutButton() {
  return (
    <form action="/api/auth/logout" method="post">
      <Button type="submit" variant="outline" size="sm">
        Sign out
      </Button>
    </form>
  );
}
