import React, { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSidebarPreferences } from "@/hooks/use-sidebar-preferences";
import { useUserProfile } from "@/hooks/use-user-profile";
import { apiClient } from "@/integrations/api/client";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: "dark" | "light";
  onSetTheme: (theme: "dark" | "light") => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  theme,
  onSetTheme,
}: SettingsDialogProps) {
  const { items, isVisible, toggleItem, resetToDefault, showAll } =
    useSidebarPreferences();
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-white/10 bg-card/95 text-foreground backdrop-blur-2xl shadow-2xl rounded-2xl p-6 max-h-[85vh] flex flex-col">
        <DialogHeader className="text-left shrink-0 pb-1">
          <DialogTitle className="font-display text-lg font-semibold text-foreground">
            Settings
          </DialogTitle>
        </DialogHeader>

        <div className="overflow-y-auto py-2 space-y-5 scrollbar-none flex-1">
          {/* Appearance Section */}
          <div className="flex items-center justify-between py-2 border-b border-white/5">
            <div>
              <p className="text-sm font-medium text-foreground">Appearance</p>
              <p className="text-xs text-muted-foreground">Select color theme</p>
            </div>

            <div className="w-32 shrink-0">
              <Select value={theme} onValueChange={(val) => onSetTheme(val as "dark" | "light")}>
                <SelectTrigger className="h-8 rounded-lg border-white/10 bg-white/[0.03] text-xs font-medium focus:ring-primary/40">
                  <SelectValue placeholder="Theme" />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-white/10 bg-card/95 backdrop-blur-xl">
                  <SelectItem value="dark" className="text-xs font-medium cursor-pointer">
                    Dark
                  </SelectItem>
                  <SelectItem value="light" className="text-xs font-medium cursor-pointer">
                    Light
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Sidebar Items Section */}
          <div className="space-y-1">
            <div className="flex items-center justify-between pb-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Sidebar Navigation
              </p>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={showAll}
                  className="hover:text-foreground transition-colors cursor-pointer"
                >
                  Show all
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={resetToDefault}
                  className="hover:text-foreground transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/5">
              {items.map((item) => {
                const checked = isVisible(item.to);
                const isLocked = item.required;

                return (
                  <div
                    key={item.to}
                    className="flex items-center justify-between py-2.5 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm text-foreground font-medium truncate">
                        {item.label}
                      </span>
                      {isLocked && (
                        <span className="text-[10px] text-muted-foreground/60 shrink-0">
                          (Always visible)
                        </span>
                      )}
                    </div>

                    <div className="shrink-0 pl-3">
                      <Switch
                        checked={checked}
                        disabled={isLocked}
                        onCheckedChange={() => toggleItem(item.to)}
                        aria-label={`Toggle ${item.label}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Account Section */}
          <div className="space-y-2 border-t border-white/5 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Account</p>
            <Link
              to="/privacy"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-lg py-1.5 text-sm text-foreground transition-colors hover:text-primary"
            >
              <ShieldCheck className="h-4 w-4 text-muted-foreground" /> Privacy Policy
            </Link>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Delete account</p>
                <p className="text-xs text-muted-foreground">Permanently remove your account and all your data.</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDeleteOpen(true)}
                className="h-8 shrink-0 rounded-lg border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground"
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
              </Button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-white/5 flex items-center justify-end shrink-0">
          <Button
            onClick={() => onOpenChange(false)}
            size="sm"
            className="rounded-xl px-5 h-8 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Done
          </Button>
        </div>
      </DialogContent>
      <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
    </Dialog>
  );
}

/** Asks for the password (or typing DELETE for Google-only accounts) before deleting everything. */
function DeleteAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: profile } = useUserProfile();
  const needsPassword = profile?.has_password !== false;
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = typed.trim() === "DELETE" && (!needsPassword || password.length > 0);

  const close = (o: boolean) => {
    if (busy) return;
    if (!o) {
      setPassword("");
      setTyped("");
    }
    onOpenChange(o);
  };

  const onDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      await apiClient.auth.deleteAccount(needsPassword ? { password, confirm: typed.trim() } : { confirm: typed.trim() });
      toast.success("Your account and all your data were deleted.");
      window.location.href = "/";
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the account.");
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-sm rounded-2xl border-destructive/30 bg-card p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-lg font-semibold text-foreground">Delete your account?</DialogTitle>
        </DialogHeader>
        <form onSubmit={onDelete} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This permanently deletes your notes, notebooks, tasks, calendar, goals, money records, reflections, AI chats and
            uploaded photos. <strong className="text-foreground">It can't be undone.</strong>
          </p>
          {needsPassword && (
            <div className="space-y-1.5">
              <label htmlFor="delete-password" className="text-xs font-medium text-foreground">Your password</label>
              <Input
                id="delete-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="delete-confirm" className="text-xs font-medium text-foreground">
              Type <span className="font-mono font-bold text-destructive">DELETE</span> to confirm
            </label>
            <Input id="delete-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => close(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!ready || busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}
              Delete forever
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
