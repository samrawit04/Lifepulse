import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Discover } from "@/components/watch/discover";
import { createPortal } from "react-dom";
import { useMusicPlayer, type VideoInfo } from "@/lib/music-player-context";
import { apiClient, type Playlist, type PlaylistItem } from "@/integrations/api/client";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import {
  Play,
  Pause,
  Plus,
  Trash2,
  ListMusic,
  Search,
  ChevronUp,
  ChevronDown,
  ExternalLink,
  AlertCircle,
  X,
  Shuffle,
  Repeat,
  Loader2,
  ArrowLeft,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/music")({
  component: MusicPage,
  head: () => ({
    meta: [
      { title: "Watch · LifePulse" },
      { name: "description", content: "Podcasts, music and documentaries picked for your growth." },
    ],
  }),
});

// ─── Recommendations (live from YouTube, personalised from your playlists) ────
type Recommendation = VideoInfo & { reason: string };

function regionFromLocale(): string | null {
  if (typeof navigator === "undefined") return null;
  const m = (navigator.language || "").match(/-([A-Z]{2})$/i);
  return m ? m[1].toUpperCase() : null;
}

function toVideoInfo(id: string, snippet: any): VideoInfo {
  return {
    videoId: id,
    title: snippet?.title ?? "Untitled",
    channelName: snippet?.channelTitle ?? "YouTube",
    thumbnail:
      snippet?.thumbnails?.high?.url ||
      snippet?.thumbnails?.medium?.url ||
      `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
    durationSeconds: 0,
  };
}

// ─── Add-to-playlist portal popover ──────────────────────────────────────────
function AddToPlaylistButton({
  video,
  playlists,
  onAdd,
  variant = "icon",
}: {
  video: VideoInfo;
  playlists: Playlist[];
  onAdd: (video: VideoInfo, playlistId: string) => void;
  variant?: "icon" | "pill";
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, right: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const openMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    setCoords({ top: rect.bottom + window.scrollY + 6, right: window.innerWidth - rect.right });
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current && !btnRef.current.contains(t) && menuRef.current && !menuRef.current.contains(t)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const h = () => setOpen(false);
    window.addEventListener("scroll", h, true);
    return () => window.removeEventListener("scroll", h, true);
  }, [open]);

  const pillCls = "flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-primary/20 hover:border-primary/40 hover:text-primary transition";
  const iconCls = "grid h-8 w-8 place-items-center rounded-full bg-white/5 text-muted-foreground hover:bg-primary/20 hover:text-primary transition";

  if (playlists.length === 0) {
    return (
      <button
        onClick={(e) => { e.stopPropagation(); toast.error("Create a playlist first!"); }}
        className={variant === "pill" ? pillCls : iconCls}
        title="Add to playlist"
      >
        <Plus className="h-4 w-4" />
        {variant === "pill" && <span>Save to Playlist</span>}
      </button>
    );
  }

  return (
    <>
      <button ref={btnRef} onClick={openMenu} className={variant === "pill" ? pillCls : iconCls} title="Add to playlist">
        <Plus className="h-4 w-4" />
        {variant === "pill" && <span>Save to Playlist</span>}
      </button>

      {open && createPortal(
        <div
          ref={menuRef}
          style={{ position: "absolute", top: coords.top, right: coords.right, zIndex: 9999 }}
          className="w-56 rounded-2xl border border-white/10 bg-sidebar/95 p-1.5 shadow-2xl overflow-hidden backdrop-blur-xl"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="border-b border-white/5 px-3 py-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Save to playlist</span>
            <X className="h-3.5 w-3.5 text-muted-foreground cursor-pointer hover:text-foreground" onClick={() => setOpen(false)} />
          </div>
          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {playlists.map((p) => (
              <button
                key={p.id}
                onClick={(e) => { e.stopPropagation(); onAdd(video, p.id); setOpen(false); }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10 transition group"
              >
                <ListMusic className="h-4 w-4 shrink-0 text-primary group-hover:scale-110 transition" />
                <span className="flex-1 truncate text-foreground/90 font-medium">{p.name}</span>
                <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded-full text-muted-foreground">{p.itemCount ?? 0}</span>
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

// ─── Video Card ───────────────────────────────────────────────────────────────
function VideoCard({
  video,
  isActive,
  isPlaying,
  playlists,
  onPlay,
  onAdd,
  badge,
}: {
  video: VideoInfo;
  isActive: boolean;
  isPlaying: boolean;
  playlists: Playlist[];
  onPlay: () => void;
  onAdd: (v: VideoInfo, pid: string) => void;
  badge?: string;
}) {
  return (
    <div
      onClick={onPlay}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border transition cursor-pointer glass-card hover:border-primary/40",
        isActive ? "border-primary/60 ring-1 ring-primary/40" : "border-white/5"
      )}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-black/60">
        <img
          src={video.thumbnail}
          alt={video.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
        />
        <div className={cn("absolute inset-0 flex items-center justify-center bg-black/40 transition-opacity", isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100")}>
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/90 text-primary-foreground shadow-xl">
            {isActive && isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current translate-x-0.5" />}
          </div>
        </div>
      </div>
      <div className="flex flex-1 items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          <h3
            className={cn("line-clamp-2 text-sm font-medium leading-snug", isActive ? "text-primary font-semibold" : "text-foreground")}
            dangerouslySetInnerHTML={{ __html: video.title }}
          />
          <p className="mt-1 truncate text-xs text-muted-foreground">{video.channelName}</p>
        </div>
        <AddToPlaylistButton video={video} playlists={playlists} onAdd={onAdd} />
      </div>
    </div>
  );
}

// ─── Main Music Page ──────────────────────────────────────────────────────────
function MusicPage() {
  const { currentVideo, isPlaying, play, playAt, playPlaylist, queue, currentIndex, isShuffle, isRepeat, toggleShuffle, toggleRepeat } =
    useMusicPlayer();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistItems, setPlaylistItems] = useState<PlaylistItem[]>([]);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [shownQuery, setShownQuery] = useState<string | null>(null); // search results showing for this query
  const [searchResults, setSearchResults] = useState<VideoInfo[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const youtubeApiKey = import.meta.env.VITE_YOUTUBE_API_KEY || "";

  useEffect(() => {
    loadPlaylists();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedPlaylist) loadPlaylistItems(selectedPlaylist.id);
    else setPlaylistItems([]);
  }, [selectedPlaylist]);

  const loadPlaylists = async () => {
    try {
      const data = await apiClient.playlists.getAll();
      setPlaylists(data);
      if (data.length > 0 && !selectedPlaylist) setSelectedPlaylist(data[0]);
    } catch {
      toast.error("Failed to load playlists");
    }
  };

  const loadPlaylistItems = async (id: string) => {
    try {
      setPlaylistItems(await apiClient.playlists.getItems(id));
    } catch {
      toast.error("Failed to load playlist items");
    }
  };

  const handleCreatePlaylist = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      const created = await apiClient.playlists.create(newPlaylistName.trim());
      setPlaylists((prev) => [created, ...prev]);
      setSelectedPlaylist(created);
      setNewPlaylistName("");
      toast.success(`Playlist "${created.name}" created`);
    } catch {
      toast.error("Failed to create playlist");
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    try {
      await apiClient.playlists.delete(id);
      const remaining = playlists.filter((p) => p.id !== id);
      setPlaylists(remaining);
      if (selectedPlaylist?.id === id) setSelectedPlaylist(remaining[0] ?? null);
      toast.success("Playlist deleted");
    } catch {
      toast.error("Failed to delete playlist");
    }
  };

  function extractYoutubeVideoId(input: string): string | null {
    const str = input.trim();
    if (!str) return null;
    const vMatch = str.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (vMatch) return vMatch[1];
    const pathMatch = str.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|live\/|shorts\/))([a-zA-Z0-9_-]{11})/);
    if (pathMatch) return pathMatch[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
    return null;
  }

  const showResults = (q: string, results: VideoInfo[]) => {
    setSearchResults(results);
    setShownQuery(q);
    contentRef.current?.scrollTo({ top: 0 });
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setIsSearching(true);
    try {
      // A pasted YouTube link plays straight away
      const id = extractYoutubeVideoId(q);
      if (id) {
        let video: VideoInfo = {
          videoId: id,
          title: "YouTube video",
          channelName: "YouTube",
          thumbnail: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
          durationSeconds: 0,
        };
        if (youtubeApiKey) {
          const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${id}&key=${youtubeApiKey}`);
          const item = res.ok ? (await res.json()).items?.[0] : null;
          if (item) video = toVideoInfo(id, item.snippet);
        }
        play(video);
        setSearchQuery("");
        return;
      }
      if (!youtubeApiKey) {
        toast.error("Set VITE_YOUTUBE_API_KEY to enable search.");
        return;
      }
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(q)}&type=video&videoEmbeddable=true&key=${youtubeApiKey}&maxResults=20`
      );
      if (!res.ok) throw new Error();
      const data = await res.json();
      showResults(
        q,
        (data.items ?? []).filter((i: any) => i.id?.videoId).map((i: any) => toVideoInfo(i.id.videoId, i.snippet))
      );
    } catch {
      toast.error("YouTube search failed");
    } finally {
      setIsSearching(false);
    }
  };

  // Play from a list: the rest of the list plays next, then similar videos (like YouTube)
  const playFromList = (video: VideoInfo, list: VideoInfo[]) => {
    play(video, list);
    contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const playlistVideos: VideoInfo[] = useMemo(
    () =>
      playlistItems.map((item) => ({
        videoId: item.videoId,
        title: item.title,
        channelName: item.channelName,
        thumbnail: item.thumbnail,
        durationSeconds: item.durationSeconds,
      })),
    [playlistItems]
  );

  const handlePlayPlaylistItem = (index: number) => {
    if (!playlistVideos.length) return;
    playPlaylist(playlistVideos, index);
    setShowPlaylists(false);
  };

  const handleAddToPlaylist = async (video: VideoInfo, playlistId: string) => {
    if (selectedPlaylist?.id === playlistId && playlistItems.some((i) => i.videoId === video.videoId)) {
      toast.info("Already in this playlist");
      return;
    }
    try {
      await apiClient.playlists.addItem(playlistId, video);
      if (selectedPlaylist?.id === playlistId) loadPlaylistItems(playlistId);
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, itemCount: (p.itemCount ?? 0) + 1 } : p)));
      toast.success("Added to playlist");
    } catch {
      toast.info("Already in this playlist");
    }
  };

  const handleRemoveFromPlaylist = async (itemId: string) => {
    if (!selectedPlaylist) return;
    try {
      await apiClient.playlists.removeItem(selectedPlaylist.id, itemId);
      setPlaylistItems((prev) => prev.filter((i) => i.id !== itemId));
      setPlaylists((prev) =>
        prev.map((p) => (p.id === selectedPlaylist.id ? { ...p, itemCount: Math.max(0, (p.itemCount ?? 1) - 1) } : p))
      );
    } catch {
      toast.error("Failed to remove");
    }
  };

  const handleMoveItem = async (index: number, direction: "up" | "down") => {
    if (!selectedPlaylist) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= playlistItems.length) return;
    const newItems = [...playlistItems];
    [newItems[index], newItems[target]] = [newItems[target], newItems[index]];
    setPlaylistItems(newItems);
    try {
      await apiClient.playlists.reorderItems(selectedPlaylist.id, newItems.map((item, idx) => ({ id: item.id, position: idx })));
    } catch {
      toast.error("Failed to reorder");
      loadPlaylistItems(selectedPlaylist.id);
    }
  };

  const goHome = () => {
    setShownQuery(null);
    setSearchResults([]);
    setSearchQuery("");
    contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const upNext = queue.slice(currentIndex + 1, currentIndex + 21).map((v, k) => ({ v, index: currentIndex + 1 + k }));

  return (
    <div className="flex h-[calc(100dvh-48px)] flex-col overflow-hidden bg-cozy-grain text-foreground lg:h-dvh">
      {/* Header: title, search, playlists */}
      <header className="flex shrink-0 items-center gap-3 border-b border-white/5 bg-background/40 px-4 py-3 backdrop-blur-md sm:px-6">
        <button onClick={goHome} className="hidden shrink-0 font-display text-2xl font-semibold text-foreground transition hover:text-primary sm:block" title="Back to Discover">
          Watch
        </button>
        {shownQuery !== null && (
          <button
            onClick={goHome}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 text-xs font-semibold text-primary transition hover:bg-primary/20"
          >
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Discover</span>
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="relative mx-auto flex min-w-0 max-w-2xl flex-1 items-center"
        >
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search or paste a YouTube link"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-10 w-full rounded-full border border-white/10 bg-white/[0.04] pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground/60 transition focus:border-primary/40 focus:outline-none focus:ring-1 focus:ring-primary/30"
          />
          {isSearching ? (
            <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-muted-foreground" />
          ) : (
            searchQuery && (
              <button type="button" onClick={goHome} className="absolute right-3 text-muted-foreground hover:text-foreground" aria-label="Clear">
                <X className="h-4 w-4" />
              </button>
            )
          )}
        </form>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowPlaylists(true)}
          className="h-10 shrink-0 gap-1.5 rounded-full border-white/10 bg-white/[0.04] px-4 text-xs font-semibold"
        >
          <ListMusic className="h-4 w-4" /> <span className="hidden sm:inline">Playlists</span>
        </Button>
      </header>

      {!youtubeApiKey && (
        <div className="mx-4 mt-3 flex shrink-0 items-center gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200 sm:mx-6">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
          <p>Add VITE_YOUTUBE_API_KEY to enable Discover and search.</p>
        </div>
      )}

      <main ref={contentRef} className="mx-auto min-h-0 w-full max-w-[1600px] flex-1 overflow-y-auto overscroll-contain px-4 pb-10 lg:px-8">
        {/* Now playing */}
        {currentVideo && (
          <section className="grid gap-6 pt-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="min-w-0">
              {/* GlobalAudioPlayer places the live YouTube player over this box */}
              <div id="music-player-slot" className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl" />
              <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="line-clamp-2 text-base font-semibold leading-snug text-foreground sm:text-lg" dangerouslySetInnerHTML={{ __html: currentVideo.title }} />
                  <p className="mt-0.5 text-xs text-muted-foreground">{currentVideo.channelName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <AddToPlaylistButton video={currentVideo} playlists={playlists} onAdd={handleAddToPlaylist} variant="pill" />
                  <a
                    href={`https://youtube.com/watch?v=${currentVideo.videoId}`}
                    target="_blank"
                    rel="noreferrer"
                    title="Open on YouTube"
                    className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/5 text-muted-foreground transition hover:bg-white/10 hover:text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {/* Up next */}
            <aside className="relative min-w-0 lg:min-h-[320px]">
              <div className="lg:absolute lg:inset-0 lg:flex lg:flex-col">
              <div className="mb-2 flex shrink-0 items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Up next</h3>
                <div className="flex items-center gap-1">
                  <button
                    onClick={toggleShuffle}
                    title="Shuffle"
                    className={cn("grid h-7 w-7 place-items-center rounded-lg transition", isShuffle ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-white/10 hover:text-foreground")}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={toggleRepeat}
                    title="Repeat this video"
                    className={cn("grid h-7 w-7 place-items-center rounded-lg transition", isRepeat ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-white/10 hover:text-foreground")}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {upNext.length === 0 ? (
                <p className="flex items-center gap-2 rounded-xl border border-dashed border-white/10 px-3 py-6 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Finding more like this…
                </p>
              ) : (
                <ul className="max-h-80 space-y-1 overflow-y-auto pr-1 lg:max-h-none lg:min-h-0 lg:flex-1">
                  {upNext.map(({ v, index }) => (
                    <li key={`${v.videoId}-${index}`}>
                      <button onClick={() => playAt(index)} className="group flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-white/5">
                        <img src={v.thumbnail} alt="" loading="lazy" className="h-14 w-24 shrink-0 rounded-lg bg-black object-cover" />
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground" dangerouslySetInnerHTML={{ __html: v.title }} />
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{v.channelName}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </aside>
          </section>
        )}

        {/* Search results or Discover */}
        <section className="pt-6">
          {shownQuery !== null ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={goHome}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 px-3 py-1.5 text-xs text-muted-foreground transition hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Discover
                </button>
                <h2 className="truncate text-base font-semibold text-foreground">Results for “{shownQuery}”</h2>
              </div>
              {searchResults.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-sm text-muted-foreground">No videos found.</p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {searchResults.map((video) => (
                    <VideoCard
                      key={video.videoId}
                      video={video}
                      isActive={currentVideo?.videoId === video.videoId}
                      isPlaying={isPlaying}
                      playlists={playlists}
                      onPlay={() => playFromList(video, searchResults)}
                      onAdd={handleAddToPlaylist}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : youtubeApiKey ? (
            <Discover
              apiKey={youtubeApiKey}
              activeVideoId={currentVideo?.videoId ?? null}
              onPlay={(video, queueVideos) => playFromList(video, queueVideos ?? [video])}
              renderActions={(video) => <AddToPlaylistButton video={video} playlists={playlists} onAdd={handleAddToPlaylist} />}
            />
          ) : null}
        </section>
      </main>

      {/* Playlists panel */}
      <Sheet open={showPlaylists} onOpenChange={setShowPlaylists}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-white/10 p-5 pb-4">
            <SheetTitle className="flex items-center gap-2 font-display text-lg">
              <ListMusic className="h-5 w-5 text-primary" /> Playlists
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-3 border-b border-white/10 p-5">
            <form onSubmit={handleCreatePlaylist} className="flex gap-2">
              <input
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name"
                className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary/40 focus:outline-none"
              />
              <Button type="submit" size="sm" className="h-9 gap-1 rounded-xl" disabled={!newPlaylistName.trim()}>
                <Plus className="h-3.5 w-3.5" /> Create
              </Button>
            </form>
            {playlists.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {playlists.map((p) => {
                  const isSelected = selectedPlaylist?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => setSelectedPlaylist(p)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                        isSelected ? "border-primary/40 bg-primary/20 text-primary" : "border-white/10 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span className="max-w-[140px] truncate">{p.name}</span>
                      <span className="rounded-full bg-white/10 px-1.5 text-[10px]">{p.itemCount ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {!selectedPlaylist ? (
              <p className="py-12 text-center text-sm text-muted-foreground">Create a playlist to save videos you love.</p>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-foreground">{selectedPlaylist.name}</h3>
                    <p className="text-xs text-muted-foreground">{playlistItems.length} videos</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {playlistItems.length > 0 && (
                      <Button size="sm" onClick={() => handlePlayPlaylistItem(0)} className="h-8 gap-1.5 rounded-full px-3 text-xs">
                        <Play className="h-3 w-3 fill-current" /> Play all
                      </Button>
                    )}
                    <button
                      onClick={() => handleDeletePlaylist(selectedPlaylist.id)}
                      title="Delete playlist"
                      className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {playlistItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-muted-foreground">
                    Tap <Plus className="inline h-3 w-3" /> on any video to add it here.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {playlistItems.map((item, index) => {
                      const active = currentVideo?.videoId === item.videoId;
                      return (
                        <li
                          key={item.id}
                          onClick={() => handlePlayPlaylistItem(index)}
                          className={cn("group flex cursor-pointer items-center gap-2.5 rounded-xl p-1.5 transition", active ? "bg-primary/10" : "hover:bg-white/5")}
                        >
                          <img src={item.thumbnail} alt="" loading="lazy" className="h-11 w-[4.5rem] shrink-0 rounded-lg bg-black object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className={cn("line-clamp-2 text-xs font-medium leading-snug", active ? "text-primary" : "text-foreground")} dangerouslySetInnerHTML={{ __html: item.title }} />
                            <p className="truncate text-[11px] text-muted-foreground">{item.channelName}</p>
                          </div>
                          <div className="flex items-center opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveItem(index, "up");
                              }}
                              disabled={index === 0}
                              className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:text-foreground disabled:opacity-20"
                              aria-label="Move up"
                            >
                              <ChevronUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveItem(index, "down");
                              }}
                              disabled={index === playlistItems.length - 1}
                              className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:text-foreground disabled:opacity-20"
                              aria-label="Move down"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveFromPlaylist(item.id);
                              }}
                              className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:text-red-400"
                              aria-label="Remove"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
