import { createFileRoute, Link, useNavigate, Outlet, useChildMatches } from "@tanstack/react-router";
import { z } from "zod";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { useEffect, useState } from "react";
import { apiClient } from "@/integrations/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

import { Eye, EyeOff, MailCheck } from "lucide-react";

const MIN_PASSWORD = 8;

const searchSchema = z.object({
  mode: fallback(z.string(), "signin").default("signin"),
});

export const Route = createFileRoute("/auth")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title: "Sign in · LifePulse" },
      { name: "description", content: "Sign in to your LifePulse workspace." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { mode } = Route.useSearch();
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);
  const childMatches = useChildMatches();

  // If we're on a child route (e.g. /auth/callback), render it instead of the login form
  if (childMatches.length > 0) {
    return <Outlet />;
  }

  useEffect(() => {
    apiClient.auth.getUser().then((user) => {
      if (user) navigate({ to: "/dashboard", replace: true });
    });
  }, [navigate]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSignup && password.length < MIN_PASSWORD) {
      toast.error(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setLoading(true);
    try {
      if (isSignup) {
        await apiClient.auth.register(email, password);
        toast.success("Account created successfully!");
        navigate({ to: "/dashboard", replace: true });
      } else {
        await apiClient.auth.login(email, password);
        navigate({ to: "/dashboard", replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const onForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiClient.auth.forgotPassword(email.trim());
      setResetSentMessage(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  if (isForgot) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cozy-grain px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-3xl border bg-card p-7 sm:p-8 shadow-soft">
          <div className="mb-6 flex flex-col items-center text-center">
            <Link to="/" className="mb-4" title="Back to home">
              <img src="/logo.png" alt="LifePulse Logo" className="h-14 w-14 rounded-2xl border border-white/10 object-cover shadow-lg" />
            </Link>
            <h1 className="font-display text-2xl font-semibold text-lagoon">Forgot your password?</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Enter your email and we'll send you a link to choose a new one.</p>
          </div>
          {resetSentMessage ? (
            <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4 text-center text-sm text-foreground">
              <MailCheck className="mx-auto mb-2 h-6 w-6 text-primary" />
              {resetSentMessage}
            </div>
          ) : (
            <form onSubmit={onForgot} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="forgot-email">Email</Label>
                <Input id="forgot-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <Button type="submit" disabled={loading} className="w-full bg-lagoon text-cream hover:bg-lagoon/90">
                {loading ? "Sending…" : "Send reset link"}
              </Button>
            </form>
          )}
          <p className="mt-5 text-center text-sm text-muted-foreground">
            <Link to="/auth" search={{ mode: "signin" }} className="font-medium text-lagoon underline-offset-4 hover:underline">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const onGoogle = () => {
    const apiBase = import.meta.env.VITE_API_URL || "http://localhost:5000";
    window.location.href = `${apiBase}/api/auth/google`;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-cozy-grain px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="rounded-3xl border bg-card p-7 sm:p-8 shadow-soft">
          <div className="flex flex-col items-center text-center mb-6">
            <Link to="/" className="group mb-4 inline-flex items-center justify-center focus:outline-none" title="Back to home">
              <img
                src="/logo.png"
                alt="LifePulse Logo"
                className="h-14 w-14 rounded-2xl object-cover border border-white/10 shadow-lg transition-transform duration-200 group-hover:scale-105"
              />
            </Link>
            <h1 className="font-display text-2xl font-semibold text-lagoon">
              {isSignup ? "Create your workspace" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {isSignup
                ? "A quiet corner for your sticky notes, notebooks, and days."
                : "Pick up right where you left off."}
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={onGoogle}
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
              <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.4-1.7 4.1-5.5 4.1-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.6 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.4 0 9-3.8 9-9.2 0-.6-.1-1.1-.2-1.6H12z"/>
            </svg>
            Continue with Google
          </Button>

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" /> or email <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                {!isSignup && (
                  <Link
                    to="/auth"
                    search={{ mode: "forgot" }}
                    className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-lagoon hover:underline"
                  >
                    Forgot password?
                  </Link>
                )}
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={isSignup ? MIN_PASSWORD : undefined}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {isSignup && (
                <p className={password && password.length < MIN_PASSWORD ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                  At least {MIN_PASSWORD} characters.
                </p>
              )}
            </div>
            <Button type="submit" disabled={loading} className="w-full bg-lagoon text-cream hover:bg-lagoon/90">
              {loading ? "…" : isSignup ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            {isSignup ? "Already have an account?" : "New to LifePulse?"}{" "}
            <Link
              to="/auth"
              search={{ mode: isSignup ? "signin" : "signup" }}
              className="font-medium text-lagoon underline-offset-4 hover:underline"
            >
              {isSignup ? "Sign in" : "Create one"}
            </Link>
          </p>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            {isSignup ? "By creating an account you agree to our " : "Read our "}
            <Link to="/privacy" className="underline underline-offset-4 hover:text-lagoon">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
