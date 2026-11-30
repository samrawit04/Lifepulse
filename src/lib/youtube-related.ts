import type { VideoInfo } from "@/lib/music-player-context";

const NOISE = /\b(official|video|audio|lyrics?|lyric video|music video|hd|4k|full|episode|ep|feat|ft|remastered|visualizer)\b/gi;

/** Turn a video title into a short search for similar videos. */
function similarQuery(video: VideoInfo) {
  const decoded = video.title.replace(/&amp;/g, "&").replace(/&#39;|&quot;/g, "'");
  const words = decoded
    .replace(/[([{][^)\]}]*[)\]}]/g, " ") // drop (Official Video), [HD] …
    .replace(NOISE, " ")
    .replace(/[|#:–—-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, 6);
  return words.length >= 2 ? words.join(" ") : `${video.channelName} ${words.join(" ")}`.trim();
}

/**
 * Videos like this one, for "keep playing" once the queue runs out
 * (YouTube's own related-videos search was retired, so we search by topic).
 */
export async function fetchSimilarVideos(video: VideoInfo, exclude: Set<string>): Promise<VideoInfo[]> {
  const key = import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined;
  if (!key) return [];
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "15",
    q: similarQuery(video),
    key,
  });
  try {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
    if (!res.ok) return [];
    const data = await res.json();
    const out: VideoInfo[] = [];
    for (const item of data.items ?? []) {
      const id: string | undefined = item.id?.videoId;
      if (!id || exclude.has(id) || out.some((v) => v.videoId === id)) continue;
      out.push({
        videoId: id,
        title: item.snippet?.title ?? "Untitled",
        channelName: item.snippet?.channelTitle ?? "YouTube",
        thumbnail:
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
        durationSeconds: 0,
      });
    }
    return out.slice(0, 10);
  } catch {
    return [];
  }
}
