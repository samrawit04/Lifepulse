import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/integrations/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MIN_PASSWORD = 8;

const searchSchema = z.object({
  uid: fallback(z.coerce.string(), "").default(""),
  token: fallback(z.coerce.string(), "").default(""),
});

export const Route = createFileRoute("/reset-password")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({ meta: [{ title: "Choose a new password · LifePulse" }, { name: "robots", content: "noindex" }] }),
  component: ResetPasswordPage,
});

/** Opened from the emailed link: lets the user choose a new password. */
function ResetPasswordPage() {
  const { uid, token } = Route.useSearch();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const linkBroken = !uid || !token;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return toast.error(`Password must be at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return toast.error("The two passwords don't match.");
    setLoading(true);
    try {
      await apiClient.auth.resetPassword(uid, token, password);
      toast.success("Password changed. You're signed in.");
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-cozy-grain px-4 py-10">
      <div className="mx-auto w-full max-w-md rounded-3xl border bg-card p-7 shadow-soft sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <Link to="/" className="mb-4" title="Back to home">
            <img src="/logo.png" alt="LifePulse Logo" className="h-14 w-14 rounded-2xl border border-white/10 object-cover shadow-lg" />
          </Link>
          <h1 className="font-display text-2xl font-semibold text-lagoon">Choose a new password</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">You'll be signed in right after.</p>
        </div>

        {linkBroken ? (
          <div className="space-y-4 text-center text-sm text-muted-foreground">
            <p>This link looks incomplete. Please open the full link from the email, or ask for a new one.</p>
            <Link to="/auth" search={{ mode: "forgot" }} className="font-medium text-lagoon underline-offset-4 hover:underline">
              Send a new link
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <div className="relative">
                <Input
                  id="new-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  autoFocus
                  minLength={MIN_PASSWORD}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className={password && password.length < MIN_PASSWORD ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                At least {MIN_PASSWORD} characters.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Type it again</Label>
              <Input
                id="confirm-password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={loading} className="w-full bg-lagoon text-cream hover:bg-lagoon/90">
              {loading ? "Saving…" : "Save new password"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
