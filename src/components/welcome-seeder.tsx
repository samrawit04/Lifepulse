import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/integrations/api/client";
import { useFolders, useItems } from "@/hooks/use-lifeos";
import { useUserSetting } from "@/hooks/use-user-setting";
import { serializeNotebookContent, type JSONNode } from "@/lib/notebook-content";
import type { Folder, Item } from "@/lib/lifeos-types";

// ─── Tiny document builders ──────────────────────────────────────────────────

const text = (t: string, bold = false): JSONNode => (bold ? { type: "text", text: t, marks: [{ type: "bold" }] } : { type: "text", text: t });
const p = (...parts: (string | JSONNode)[]): JSONNode => {
  const content = parts.filter((x) => x !== "").map((x) => (typeof x === "string" ? text(x) : x));
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};
const h = (level: 1 | 2 | 3, t: string): JSONNode => ({ type: "heading", attrs: { level }, content: [text(t)] });
const bullets = (...items: (string | JSONNode)[][]): JSONNode => ({
  type: "bulletList",
  content: items.map((parts) => ({ type: "listItem", content: [p(...parts)] })),
});
const tasks = (...items: string[]): JSONNode => ({
  type: "taskList",
  content: items.map((t) => ({ type: "taskItem", attrs: { checked: false }, content: [p(t)] })),
});
const doc = (...content: JSONNode[]) => serializeNotebookContent({ type: "doc", content });

const WELCOME_NOTEBOOKS: { name: string; page: string; content: string }[] = [
  {
    name: "Welcome",
    page: "Start here",
    content: doc(
      h(2, "Welcome to your notebooks"),
      p("This is your space for longer notes: plans, journals, meeting notes and anything you want to keep."),
      h(3, "How it works"),
      bullets(
        [text("Notebooks", true), " hold your folders and pages. Add one from the sidebar."],
        [text("Pages", true), " are where you write. Use the toolbar for headings, lists, checklists and tables."],
        [text("Paste anything", true), " from Docs, Word or the web and the formatting comes with it."],
        [text("Add media", true), " with the bar at the bottom: photos, audio, video and files."]
      ),
      h(3, "Try it now"),
      tasks("Rename this page or write something below", "Create your own notebook", "Delete these welcome notebooks when you're ready"),
      p("Everything saves automatically.")
    ),
  },
  {
    name: "Personal",
    page: "Ideas & reflections",
    content: doc(
      h(2, "Ideas & reflections"),
      p("A place for your own thoughts. A few prompts to get started:"),
      bullets(["What went well this week?"], ["What do I want more of in my life?"], ["One thing I'm grateful for today"]),
      p("")
    ),
  },
  {
    name: "Work",
    page: "Meeting notes",
    content: doc(
      h(2, "Meeting notes"),
      p(text("Date: ", true), ""),
      p(text("Attendees: ", true), ""),
      h(3, "Agenda"),
      bullets([""]),
      h(3, "Action items"),
      tasks("")
    ),
  },
];

const WELCOME_STICKY =
  "Welcome to Sticky Notes!\n\nDouble-click anywhere on the board to add a note. Drag notes to move them and pick a colour you like.\n\nDelete this one whenever you're ready.";

const LIFE_RULES_STICKY =
  "My life rules\n\n1. \n2. \n3. \n\nThe promises you keep to yourself. Replace the numbers with your own rules.";

/**
 * Gives brand-new users a friendly start: three notebooks (Welcome, Personal, Work)
 * a welcome sticky note and a "My life rules" starter note. Runs once per account; existing users with their own
 * notes are only marked as done, nothing is added for them.
 */
export function WelcomeSeeder() {
  const qc = useQueryClient();
  const items = useItems();
  const folders = useFolders();
  const seeded = useUserSetting<boolean>("welcome-seeded", false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    if (items.isLoading || folders.isLoading || seeded.isLoading) return;
    if (!items.data || !folders.data) return; // couldn't load: try again next visit
    if (seeded.hasSavedValue) return;
    started.current = true;

    const isNewUser =
      folders.data.length === 0 && !items.data.some((i) => i.type === "sticky" || i.type === "notebook_page");

    (async () => {
      try {
        if (isNewUser) {
          for (const nb of WELCOME_NOTEBOOKS) {
            const folder = await apiClient.post<Folder>("/api/folders", { name: nb.name, parent_folder_id: null });
            await apiClient.post<Item>("/api/items", { type: "notebook_page", title: nb.page, content: nb.content, folder_id: folder.id });
          }
          await apiClient.post<Item>("/api/items", {
            type: "sticky",
            content: WELCOME_STICKY,
            color: "sage",
            pos_x: 60,
            pos_y: 90,
            width: 300,
            height: 300,
          });
          await apiClient.post<Item>("/api/items", {
            type: "sticky",
            content: LIFE_RULES_STICKY,
            color: "lilac",
            pos_x: 400,
            pos_y: 90,
            width: 280,
            height: 300,
          });
          qc.invalidateQueries({ queryKey: ["folders"] });
          qc.invalidateQueries({ queryKey: ["items"] });
        }
        seeded.save(true);
      } catch {
        started.current = false; // try again on the next visit
      }
    })();
  }, [items.isLoading, folders.isLoading, seeded.isLoading, seeded.hasSavedValue, items.data, folders.data, seeded, qc]);

  return null;
}
