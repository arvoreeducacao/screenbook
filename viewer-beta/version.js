const COOKIE = "screenbook_viewer";

export function leaveBeta() {
  document.cookie = `${COOKIE}=; path=/; max-age=0; samesite=lax`;
  location.reload();
}
