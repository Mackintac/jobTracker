// Ashby job board fetcher.
// API: https://api.ashbyhq.com/posting-api/job-board/{slug}
import { fetchJson, str } from "../http.js";

export async function fetchJobs(slug, _options = {}) {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  const data = await fetchJson(url);
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];

  return jobs.map((job) => ({
    id: str(job.id),
    title: str(job.title),
    location: str(job.location),
    url: str(job.jobUrl || job.applyUrl),
    department: str(job.department || job.team),
    postedAt: str(job.publishedDate || job.publishedAt || ""),
  }));
}
