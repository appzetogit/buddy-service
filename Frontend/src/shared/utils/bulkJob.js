const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Bulk import that reports real progress. The upload is sent with async=true; the server answers
 * { jobId, total } as soon as the file is in and keeps importing, so we poll `poll(jobId)` and report
 * rows done through onJobProgress(done, total). Resolves with the SAME shape the old one-shot request
 * gave ({ data: { data: result } }), so the pages need no other change. A server that does not know
 * async answers with the finished result at once; that is returned unchanged.
 */
export async function runBulkJob({ send, poll, config = {} }) {
  const { onJobProgress, ...axiosConfig } = config;
  const res = await send(axiosConfig);
  const job = res?.data?.data;
  if (!job?.jobId) return res;

  let failedPolls = 0;
  const giveUpAt = Date.now() + 30 * 60 * 1000;
  while (Date.now() < giveUpAt) {
    await sleep(800);
    let status;
    try {
      status = (await poll(job.jobId))?.data?.data;
      failedPolls = 0;
    } catch (error) {
      if (error?.response?.status === 404 || ++failedPolls >= 5) throw error; // a flaky network is retried, a lost job is not
      continue;
    }
    onJobProgress?.(status.processed, status.total || job.total);
    if (status.state === "done") return { ...res, data: { ...res.data, data: status.result } };
    if (status.state === "failed") {
      throw Object.assign(new Error(status.error), { response: { data: { message: status.error } } });
    }
  }
  throw Object.assign(new Error("The import is taking too long"), { response: { data: { message: "The import is taking too long. Check which items were added before uploading again." } } });
}
