// Resolve public Yandex Disk media from explicit links in sanitized instructions.
// Never evaluate scripts or event handlers supplied by project HTML.
const cache = new Map<string, { href: string; expires: number }>();
const pending = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();
let lastRequest = 0;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function publicLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["disk.360.yandex.ru", "disk.yandex.ru", "disk.yandex.com", "yadi.sk"].includes(url.hostname)) return null;
    if (!/^\/(i|d)\/[\w-]+\/?$/.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

function resolveLink(key: string): Promise<string> {
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) return Promise.resolve(saved.href);
  const existing = pending.get(key);
  if (existing) return existing;
  const job = queue.then(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await sleep(Math.max(0, 2200 - (Date.now() - lastRequest)));
      lastRequest = Date.now();
      const response = await fetch("https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=" + encodeURIComponent(key), {
        credentials: "omit", signal: AbortSignal.timeout(20000),
      });
      if ([429, 503].includes(response.status) && attempt < 3) {
        const retry = response.headers.get("Retry-After");
        const seconds = retry === null ? NaN : Number(retry);
        await sleep(Math.min(60000, Math.max(2200, Number.isFinite(seconds) ? seconds * 1000 : 3500 * 2 ** attempt)));
        continue;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (typeof data.href !== "string" || new URL(data.href).protocol !== "https:") throw new Error("Invalid media URL");
      cache.set(key, { href: data.href, expires: Date.now() + 10 * 60 * 1000 });
      if (cache.size > 128) cache.delete(cache.keys().next().value!);
      return data.href as string;
    }
    throw new Error("Unable to resolve media");
  });
  queue = job.catch(() => {});
  pending.set(key, job);
  void job.then(() => pending.delete(key), () => pending.delete(key));
  return job;
}

export function attachInstructionMedia(root: HTMLElement) {
  let disposed = false;
  const cleanups: (() => void)[] = [];
  const observer = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer?.unobserve(entry.target);
      entry.target.querySelector("img, video")?.dispatchEvent(new Event("instruction-media-load"));
    }
  }, { rootMargin: "200px", threshold: 0 }) : null;

  root.querySelectorAll<HTMLImageElement | HTMLVideoElement>(".media-with-link > img, .media-with-link > video").forEach(media => {
    const wrapper = media.parentElement;
    const link = wrapper?.querySelector<HTMLAnchorElement>("a.media-yandex-link");
    if (link) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
    const key = publicLink(link?.href ?? "");
    if (!wrapper || !key || media.getAttribute("src")) return;
    let loading = false;
    const video = media instanceof HTMLVideoElement ? media : null;
    const autoplay = video && (video.id === "bodyKeypointsVideo1" || video.id === "handKeypointsVideo" || !!video.closest(".ref-card"));
    if (video) {
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      if (autoplay) { video.muted = true; video.loop = true; video.autoplay = true; }
    }
    const status = document.createElement("div");
    status.className = "yandex-media-error";
    status.setAttribute("role", "status");
    status.style.display = "none";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Повторить";
    const message = document.createElement("span");
    status.append(message, retry);
    wrapper.append(status);
    const error = (reason: string) => {
      if (disposed) return;
      loading = false;
      cache.delete(key);
      status.style.display = "block";
      message.textContent = "Не удалось загрузить файл (" + reason + "). ";
      retry.hidden = false;
    };
    const load = async () => {
      if (disposed || loading || media.getAttribute("src")) return;
      loading = true;
      status.style.display = "block";
      message.textContent = "Загрузка с Яндекс Диска…";
      retry.hidden = true;
      try {
        const href = await resolveLink(key);
        if (disposed) return;
        media.src = href;
        if (video) {
          video.load();
          if (autoplay) void video.play().catch(() => {});
        }
      } catch (e) { error(e instanceof Error ? e.message : "network error"); }
      finally { loading = false; }
    };
    const loaded = () => { status.style.display = "none"; };
    const failed = () => error("media error");
    const retryLoad = () => { media.removeAttribute("src"); cache.delete(key); void load(); };
    const start = () => void load();
    const fullscreen = () => {
      if (video) { void video.requestFullscreen?.().catch(() => {}); }
      else if (media instanceof HTMLImageElement && media.complete && media.naturalWidth) void media.requestFullscreen?.().catch(() => {});
    };
    media.addEventListener("instruction-media-load", start);
    media.addEventListener(video ? "loadedmetadata" : "load", loaded);
    media.addEventListener("error", failed);
    const fullscreenEvent = video ? "dblclick" : "click";
    media.addEventListener(fullscreenEvent, fullscreen);
    retry.addEventListener("click", retryLoad);
    // Images without src may have zero intrinsic height; observe their wrapper instead.
    if (observer) observer.observe(wrapper); else start();
    cleanups.push(() => {
      media.removeEventListener("instruction-media-load", start);
      media.removeEventListener(video ? "loadedmetadata" : "load", loaded);
      media.removeEventListener("error", failed);
      media.removeEventListener(fullscreenEvent, fullscreen);
      retry.removeEventListener("click", retryLoad);
      if (video) video.pause();
      media.removeAttribute("src");
      if (video) video.load();
      status.remove();
    });
  });
  return () => { disposed = true; observer?.disconnect(); cleanups.forEach(cleanup => cleanup()); };
}
