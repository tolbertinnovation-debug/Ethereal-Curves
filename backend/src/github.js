/* GitHub storage: the website's files live in the repository, and GitHub
   Pages publishes every commit to main. Saving a product = one commit. */

import { HttpError, utf8ToBase64 } from "./util.js";

function api(env) { return (env.GITHUB_API || "https://api.github.com").replace(/\/$/, ""); }
function repo(env) { return env.GITHUB_REPO; }
function branch(env) { return env.GITHUB_BRANCH || "main"; }

async function gh(env, path, { method = "GET", body, raw } = {}) {
  if (!env.STORE_GITHUB_TOKEN) throw new HttpError(503, "The store is not connected to GitHub yet (STORE_GITHUB_TOKEN is missing).");
  const res = await fetch(api(env) + path, {
    method,
    headers: {
      authorization: `Bearer ${env.STORE_GITHUB_TOKEN}`,
      accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "ethereal-curves-store",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = "";
    try { msg = (await res.json()).message || ""; } catch { /* ignore */ }
    const err = new HttpError(res.status === 401 || res.status === 403 ? 502 : res.status === 404 ? 404 : 502,
      res.status === 401 ? "GitHub rejected the store's token. Make a new token (see the setup guide)." :
      res.status === 403 ? "The GitHub token is not allowed to change this repository. Check its permissions." :
      `GitHub error ${res.status}${msg ? ": " + msg : ""}`);
    err.githubStatus = res.status;
    throw err;
  }
  return raw ? res.text() : res.json();
}

export async function headCommit(env) {
  const ref = await gh(env, `/repos/${repo(env)}/git/ref/heads/${branch(env)}`);
  return ref.object.sha;
}

export async function readFileAt(env, path, ref) {
  return gh(env, `/repos/${repo(env)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`, { raw: true });
}

/* Read files at the current head, let `build` return the files to write,
   and commit them in one go. Retries if someone else committed meanwhile.
   build(read) -> { message, files: [{ path, text } | { path, base64 }] } */
export async function commitFiles(env, build) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await headCommit(env);
    const read = path => readFileAt(env, path, head);
    const { message, files } = await build(read);
    if (!files.length) return { commit: head, unchanged: true };

    const commit = await gh(env, `/repos/${repo(env)}/git/commits/${head}`);
    const tree = [];
    for (const f of files) {
      const blob = await gh(env, `/repos/${repo(env)}/git/blobs`, {
        method: "POST",
        body: { content: f.base64 ?? utf8ToBase64(f.text), encoding: "base64" },
      });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await gh(env, `/repos/${repo(env)}/git/trees`, { method: "POST", body: { base_tree: commit.tree.sha, tree } });
    const newCommit = await gh(env, `/repos/${repo(env)}/git/commits`, {
      method: "POST",
      body: { message, tree: newTree.sha, parents: [head], author: { name: "Ethereal Curves Admin", email: "admin@etherealcurves.com" } },
    });
    try {
      await gh(env, `/repos/${repo(env)}/git/refs/heads/${branch(env)}`, { method: "PATCH", body: { sha: newCommit.sha, force: false } });
      return { commit: newCommit.sha };
    } catch (e) {
      if (e.githubStatus === 422 && attempt < 2) continue; // main moved on; redo on top of it
      throw e;
    }
  }
  throw new HttpError(409, "The store changed while saving. Please try again.");
}
