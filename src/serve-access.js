const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function isLocalHost(host) {
  return LOCAL_HOSTS.has(String(host ?? ""));
}

export function serveAccess({ host, login, accessRepo = null, repoCheck = null, storeCheck = null, env = process.env }) {
  const anonymous = env.SCREENBOOK_ALLOW_ANONYMOUS === "1";
  if (!login) {
    if (isLocalHost(host) || anonymous) return { canRead: null };
    throw new Error(
      `screenbook serve on ${host} has no sign-in, so anyone who reaches it could read and write. Set SCREENBOOK_GITHUB_CLIENT_ID, SCREENBOOK_GITHUB_CLIENT_SECRET and SCREENBOOK_SESSION_SECRET, listen on 127.0.0.1, or set SCREENBOOK_ALLOW_ANONYMOUS=1 to open it on purpose.`,
    );
  }
  if (accessRepo) {
    if (repoCheck) return { canRead: repoCheck };
    throw new Error(
      `SCREENBOOK_ACCESS_REPO=${accessRepo} needs SCREENBOOK_GITHUB_APP_ID and SCREENBOOK_GITHUB_APP_PRIVATE_KEY to check who may read, and the repository as owner/name. Without them any GitHub account would get in.`,
    );
  }
  if (storeCheck) return { canRead: storeCheck };
  throw new Error(
    "GitHub sign-in needs a repository to check who may read: set SCREENBOOK_ACCESS_REPO, or use a GitHub store. Without it any GitHub account would get in.",
  );
}
