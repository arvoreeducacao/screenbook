export function readHostAccess(doc) {
  const meta = doc.querySelector('meta[name="screenbook-capabilities"]');
  if (!meta) return { edit: true, comment: true };
  const granted = new Set(String(meta.getAttribute("content") ?? "").split(/\s+/).filter(Boolean));
  const edit = granted.has("edit");
  return { edit, comment: edit || granted.has("comment") };
}

export function ownsSticky(sticky, login) {
  return Boolean(login) && typeof sticky?.login === "string" && sticky.login.toLowerCase() === login.toLowerCase();
}

export function mayChangeSticky(sticky, { access, login }) {
  if (!access.comment) return false;
  return access.edit || ownsSticky(sticky, login);
}
