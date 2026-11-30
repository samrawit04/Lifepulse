import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { fetchSimilarVideos } from "@/lib/youtube-related";

export interface VideoInfo {
  videoId: string;
  title: string;
  thumbnail: string;
  channelName: string;
  durationSeconds: number;
}

interface MusicPlayerState {
  currentVideo: VideoInfo | null;
  queue: VideoInfo[];
  currentIndex: number;
  isPlaying: boolean;
  isMiniPlayerVisible: boolean;
  isShuffle: boolean;
  isRepeat: boolean;
  /** "auto" keeps going with similar videos when the queue ends (like YouTube); "playlist" loops the playlist. */
  source: "auto" | "playlist";
}

interface MusicPlayerActions {
  play: (video: VideoInfo, queue?: VideoInfo[]) => void;
  playPlaylist: (videos: VideoInfo[], startIndex?: number) => void;
  next: () => void;
  /** Jump to a video already in the queue. */
  playAt: (index: number) => void;
  prev: () => void;
  pause: () => void;
  resume: () => void;
  dismiss: () => void;
  addToQueue: (video: VideoInfo) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
}

const MusicPlayerContext = createContext<
  (MusicPlayerState & MusicPlayerActions) | null
>(null);

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MusicPlayerState>({
    currentVideo: null,
    queue: [],
    currentIndex: 0,
    isPlaying: false,
    isMiniPlayerVisible: false,
    isShuffle: false,
    isRepeat: false,
    source: "auto",
  });

  // Keep a stable ref so callbacks don't stale-close over state
  const stateRef = useRef(state);
  stateRef.current = state;

  const start = useCallback((video: VideoInfo, q: VideoInfo[], idx: number, source: "auto" | "playlist") => {
    setState((s) => ({
      ...s,
      currentVideo: video,
      queue: q,
      currentIndex: idx >= 0 ? idx : 0,
      isPlaying: true,
      isMiniPlayerVisible: true,
      source,
    }));
  }, []);

  const play = useCallback(
    (video: VideoInfo, queue?: VideoInfo[]) => {
      const q = queue ?? [video];
      start(video, q, q.findIndex((v) => v.videoId === video.videoId), "auto");
    },
    [start],
  );

  const playPlaylist = useCallback(
    (videos: VideoInfo[], startIndex = 0) => {
      if (!videos.length) return;
      const validIdx = Math.max(0, Math.min(startIndex, videos.length - 1));
      start(videos[validIdx], videos, validIdx, "playlist");
    },
    [start],
  );

  // ── Keep playing: add similar videos before the queue runs out ──
  const filling = useRef<Promise<number> | null>(null);
  const filledFor = useRef<string | null>(null);
  const fillQueue = useCallback((): Promise<number> => {
    const { currentVideo, queue } = stateRef.current;
    if (!currentVideo) return Promise.resolve(0);
    if (filling.current) return filling.current;
    filledFor.current = currentVideo.videoId;
    const exclude = new Set(queue.map((v) => v.videoId));
    filling.current = fetchSimilarVideos(currentVideo, exclude)
      .then((more) => {
        if (more.length) setState((s) => ({ ...s, queue: [...s.queue, ...more] }));
        return more.length;
      })
      .finally(() => {
        filling.current = null;
      });
    return filling.current;
  }, []);

  useEffect(() => {
    const { currentVideo, queue, currentIndex, source } = state;
    if (!currentVideo || source !== "auto") return;
    if (currentIndex >= queue.length - 2 && filledFor.current !== currentVideo.videoId) void fillQueue();
  }, [state, fillQueue]);

  const playAt = useCallback((index: number) => {
    setState((s) => (s.queue[index] ? { ...s, currentVideo: s.queue[index], currentIndex: index, isPlaying: true } : s));
  }, []);

  const next = useCallback(() => {
    const { queue, currentIndex, isShuffle, isRepeat, source } = stateRef.current;
    if (!queue.length) return;

    // End of an auto queue: fetch more like YouTube instead of starting over
    if (source === "auto" && !isRepeat && !isShuffle && currentIndex >= queue.length - 1) {
      void fillQueue().then((added) => {
        const cur = stateRef.current;
        const idx = added > 0 || cur.queue.length > currentIndex + 1 ? currentIndex + 1 : 0;
        setState((s) => ({ ...s, currentVideo: s.queue[idx] ?? s.currentVideo, currentIndex: s.queue[idx] ? idx : s.currentIndex, isPlaying: true }));
      });
      return;
    }

    let nextIdx = currentIndex;

    if (isRepeat) {
      // Repeat current track: keep same index
    } else if (isShuffle && queue.length > 1) {
      // Choose random index different from current index
      do {
        nextIdx = Math.floor(Math.random() * queue.length);
      } while (nextIdx === currentIndex);
    } else {
      // Normal sequential play
      nextIdx = (currentIndex + 1) % queue.length;
    }

    setState((s) => ({
      ...s,
      currentVideo: queue[nextIdx],
      currentIndex: nextIdx,
      isPlaying: true,
    }));
  }, [fillQueue]);

  const prev = useCallback(() => {
    const { queue, currentIndex, isShuffle, isRepeat } = stateRef.current;
    if (!queue.length) return;

    let prevIdx = currentIndex;

    if (isRepeat) {
      // Repeat current track
    } else if (isShuffle && queue.length > 1) {
      do {
        prevIdx = Math.floor(Math.random() * queue.length);
      } while (prevIdx === currentIndex);
    } else {
      prevIdx = (currentIndex - 1 + queue.length) % queue.length;
    }

    setState((s) => ({
      ...s,
      currentVideo: queue[prevIdx],
      currentIndex: prevIdx,
      isPlaying: true,
    }));
  }, []);

  const pause = useCallback(
    () => setState((s) => ({ ...s, isPlaying: false })),
    [],
  );
  const resume = useCallback(
    () => setState((s) => ({ ...s, isPlaying: true })),
    [],
  );
  const dismiss = useCallback(
    () =>
      setState((s) => ({
        ...s,
        isPlaying: false,
        isMiniPlayerVisible: false,
      })),
    [],
  );
  const addToQueue = useCallback((video: VideoInfo) => {
    setState((s) => ({ ...s, queue: [...s.queue, video] }));
  }, []);

  const toggleShuffle = useCallback(() => {
    setState((s) => ({ ...s, isShuffle: !s.isShuffle }));
  }, []);

  const toggleRepeat = useCallback(() => {
    setState((s) => ({ ...s, isRepeat: !s.isRepeat }));
  }, []);

  return (
    <MusicPlayerContext.Provider
      value={{
        ...state,
        play,
        playPlaylist,
        next,
        playAt,
        prev,
        pause,
        resume,
        dismiss,
        addToQueue,
        toggleShuffle,
        toggleRepeat,
      }}
    >
      {children}
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer() {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) throw new Error("useMusicPlayer must be inside MusicPlayerProvider");
  return ctx;
}
