// Lever postings fetcher.
// API: https://api.lever.co/v0/postings/{slug}?mode=json
import { fetchJson, str } from "../http.js";

export async function fetchJobs(slug, _options = {}) {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const data = await fetchJson(url);
  const postings = Array.isArray(data) ? data : [];

  return postings.map((p) => ({
    id: str(p.id),
    title: str(p.text),
    location: str(p.categories?.location),
    url: str(p.hostedUrl || p.applyUrl),
    department: str(p.categories?.department || p.categories?.team),
    // Lever createdAt is epoch milliseconds.
    postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : "",
  }));
}
