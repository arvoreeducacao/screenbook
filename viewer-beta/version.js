const COOKIE = "screenbook_viewer";

export function leaveBeta() {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${COOKIE}=classic; path=/; max-age=31536000; samesite=lax${secure}`;
  location.reload();
}
