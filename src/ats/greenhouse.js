// Greenhouse job board fetcher.
// API: https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true
import { fetchJson, str } from "../http.js";

export async function fetchJobs(slug, _options = {}) {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  const data = await fetchJson(url);
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];

  return jobs.map((job) => ({
    id: str(job.id),
    title: str(job.title),
    location: str(job.location?.name),
    url: str(job.absolute_url),
    department: str(job.departments?.[0]?.name),
    postedAt: str(job.updated_at || job.first_published || ""),
  }));
}
