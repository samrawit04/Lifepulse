import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

/** Put the address people can write to about their data here. Leave empty to hide the line. */
const CONTACT_EMAIL = "";
const LAST_UPDATED = "December 12, 2026";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy · LifePulse" },
      { name: "description", content: "What LifePulse stores, why, who helps run it, and how to delete your data." },
    ],
  }),
  component: PrivacyPage,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-semibold text-foreground">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-cozy-grain px-4 py-10">
      <article className="mx-auto max-w-2xl space-y-7 rounded-3xl border bg-card p-7 shadow-soft sm:p-10">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to LifePulse
        </Link>
        <header className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-lagoon">Privacy Policy</h1>
          <p className="text-xs text-muted-foreground">Last updated {LAST_UPDATED}</p>
        </header>

        <p className="text-sm leading-relaxed text-muted-foreground">
          LifePulse is a personal workspace for your notes, tasks, calendar, money and reflections. This page explains, in
          plain words, what we keep and what we do with it. The short version: your data is yours, we use it only to run
          the app for you, and we never sell it.
        </p>

        <Section title="What we store">
          <ul className="list-disc space-y-1 pl-5">
            <li>Your account: email address, display name, profile photo, and a securely hashed password (we can't read it).</li>
            <li>What you create: sticky notes, notebooks, tasks, events, goals, expenses, income, debts, playlists, reflections and AI chats.</li>
            <li>Files you add: photos, selfies, voice answers and other attachments.</li>
            <li>Settings and preferences, such as theme, sidebar layout and your slogan.</li>
          </ul>
          <p>We don't use advertising trackers, and we don't build profiles of you for anyone else.</p>
        </Section>

        <Section title="Why we use it">
          <p>
            Only to make LifePulse work for you: to show your things on any device you sign in from, to send reminders you set,
            and to answer your questions in the AI assistant. We may look at basic error logs to fix problems.
          </p>
        </Section>

        <Section title="Services that help run LifePulse">
          <ul className="list-disc space-y-1 pl-5">
            <li><strong className="text-foreground">Vercel</strong> hosts the website and <strong className="text-foreground">Render</strong> hosts the server and database.</li>
            <li><strong className="text-foreground">Cloudinary</strong> stores the photos and audio files you upload.</li>
            <li>
              <strong className="text-foreground">Google Gemini</strong> writes the AI assistant's answers. When you use the assistant, your
              question and a summary of your tasks, notes, events and spending are sent to Google so it can answer.
            </li>
            <li><strong className="text-foreground">YouTube</strong> provides the videos on the Watch page; playing a video is subject to YouTube's own policies.</li>
            <li><strong className="text-foreground">Google Sign-In</strong> is used if you choose "Continue with Google".</li>
            <li>An email service sends password reset links.</li>
          </ul>
          <p>These services only receive what they need to do their job.</p>
        </Section>

        <Section title="Keeping it safe">
          <p>
            Connections are encrypted (HTTPS), passwords are stored as one-way hashes, and every account can only reach its own
            data. No system is perfect, so please use a strong password you don't use elsewhere.
          </p>
        </Section>

        <Section title="Your choices">
          <ul className="list-disc space-y-1 pl-5">
            <li>You can edit or delete anything you've created at any time.</li>
            <li>
              You can delete your whole account in <strong className="text-foreground">Settings → Delete account</strong>. This permanently
              removes your account and everything in it, including uploaded files. It can't be undone.
            </li>
          </ul>
        </Section>

        <Section title="Children">
          <p>LifePulse isn't meant for children under 13, and we don't knowingly collect their data.</p>
        </Section>

        <Section title="Changes and contact">
          <p>If this policy changes, we'll update the date at the top of this page.</p>
          {CONTACT_EMAIL && (
            <p>
              Questions about your data? Write to{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-lagoon underline underline-offset-4">
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          )}
        </Section>
      </article>
    </div>
  );
}
